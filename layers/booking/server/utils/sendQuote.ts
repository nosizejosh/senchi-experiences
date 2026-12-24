import { refreshBookingTaxes } from './bookingTaxes'
import { eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { booking, bookingLine, hold } from '~~/server/database/schema'
import type { BookingStatus } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { splitPayment } from '../../../catalogue/shared/utils/quote'
import { BookingError } from './submitBooking'
import { stopLines, type NewStop } from './quoteStops'
import { shareAmount } from '../../shared/utils/staff'

export const quoteBody = z.object({
  /** A price for every stop on the booking, in pesewas; 0 for a stop that's included */
  lines: z.array(z.object({
    product: z.string().regex(/^[a-z0-9-]{2,80}$/),
    amountPesewas: z.number().int().min(0).max(100_000_000)
  })).min(1).max(20),
  /** The last day the guest can pay this quote (YYYY-MM-DD) */
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** What the guest reads with the quote: what's included, the plan for the day */
  note: z.string().trim().max(1000).optional(),
  /** Stops to add from the host's own published catalogue, on a day of the trip (#376, D144); each needs a price in `lines` */
  add: z.array(z.object({
    product: z.string().regex(/^[a-z0-9-]{2,80}$/),
    day: z.number().int().min(0).max(30).optional()
  })).max(12).refine(a => new Set(a.map(x => x.product)).size === a.length, 'each stop once').optional(),
  /** Stops to take off before quoting (#376, D144); at least one stop stays */
  remove: z.array(z.string().regex(/^[a-z0-9-]{2,80}$/)).max(20).optional()
})
export type QuoteBody = z.infer<typeof quoteBody>

/**
 * Sends (or re-sends) a quote on a booking waiting for one (#39, D5, D81).
 * Josh prices each stop; the total is their sum and the deposit and balance
 * date come from the booking's own policy snapshot (Team quote: 50%, the
 * balance 7 days before), the same way the quote engine splits them
 * (`splitPayment()`, D57: inside the balance window the whole total is due).
 * The booking becomes `quoted` with its lines `quoted`; it can be paid until
 * `validUntil`, which can't be in the past or after the trip. Nothing is
 * held: a quoted day is arranged with the partners before it's priced.
 *
 * Stops can be added and taken off in the same save (#376, D144): an added
 * stop comes from the host's own published catalogue, laid out and priced
 * for the group by the quote engine like a guest's (D35, D39), and copies
 * its terms and partner rate like submit; a removed stop's line goes. A
 * request or quote holds nothing, so no place moves; the guest's link is the
 * booking's and keeps working. Every change is in the history.
 */
export async function sendQuote(code: string, body: QuoteBody, by: { userId: string, organizationId: string }) {
  const today = new Date().toISOString().slice(0, 10)
  const db = getAdminDB()
  // Added stops are planned before the lock: the quote engine reads only the catalogue
  let added: NewStop[] = []
  if (body.add?.length) {
    const [b] = await db.select().from(booking).where(eq(booking.code, code)).limit(1)
    if (!b || b.organizationId !== by.organizationId) throw new BookingError(404, 'Booking not found')
    added = await stopLines(b, body.add)
  }
  const result = await db.transaction(async (tx) => {
    const [found] = await tx.select({ id: booking.id, organizationId: booking.organizationId }).from(booking).where(eq(booking.code, code)).limit(1)
    if (!found || found.organizationId !== by.organizationId) throw new BookingError(404, 'Booking not found')
    await tx.execute(sql`select id from booking where id = ${found.id}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    if (b!.status !== 'requested' && b!.status !== 'quoted') throw new BookingError(409, `Only a request can be quoted; this booking is ${b!.status}.`)
    // A group has split this quote into shares (#534, D222): a new price would leave the shares short or over
    if (b!.split) throw new BookingError(409, 'The group has split this quote between them, so its price is set. Cancel it to price it again.')
    if (body.validUntil < today) throw new BookingError(400, 'The quote can\'t run out before today.')
    if (body.validUntil > b!.onDate) throw new BookingError(400, 'The quote must run out on or before the day of the trip.')

    const changes = await changeStops(tx, b!, await tx.select().from(bookingLine).where(eq(bookingLine.bookingId, b!.id)), added, body.remove ?? [])
    // The stops the quote prices: every one not taken off (#376, D144)
    const lines = (await tx.select().from(bookingLine).where(eq(bookingLine.bookingId, b!.id))).filter(l => l.status !== 'cancelled')
    const priced = new Map(body.lines.map(l => [l.product, l.amountPesewas]))
    const missing = lines.filter(l => !priced.has(l.productSlug)).map(l => l.productSlug)
    const extra = [...priced.keys()].filter(p => !lines.some(l => l.productSlug === p))
    if (missing.length || extra.length) throw new BookingError(400, 'Price every stop on the booking, and only those.', { missing, extra })
    const total = [...priced.values()].reduce((n, a) => n + a, 0)
    if (total <= 0) throw new BookingError(400, 'A quote needs a total above zero.')

    const policy = b!.policy
    const split = splitPayment(total, { date: b!.onDate, depositPercent: policy?.depositPercent ?? 100, balanceDaysBefore: policy?.balanceDaysBefore ?? null, today })
    // A stop with several lines (an airport pick-up's arrivals, #540) shares its amount between them, adding up exactly
    for (const [product, amount] of priced) {
      const mine = lines.filter(l => l.productSlug === product).sort((x, y) => x.sortOrder - y.sortOrder)
      const parts = shareAmount(amount, mine.map(l => l.units))
      for (const [i, l] of mine.entries()) {
        await tx.update(bookingLine).set({ amountPesewas: parts[i]!, unitPricePesewas: null, nightRates: null, status: 'quoted' }).where(eq(bookingLine.id, l.id))
      }
    }
    await tx.update(booking).set({
      status: 'quoted',
      totalPesewas: total,
      depositPesewas: split.depositPesewas,
      balancePesewas: split.balancePesewas,
      balanceDueDate: split.balanceDueDate,
      quoteValidUntil: body.validUntil,
      quoteNote: body.note || null,
      quotedAt: new Date(),
      quotedBy: by.userId
    }).where(eq(booking.id, b!.id))
    // The host's prices include taxes like any other (#549, D215): split them under the booking's own terms
    await refreshBookingTaxes(tx, b!.id)
    return { code: b!.code, from: b!.status as BookingStatus, total, deposit: split.depositPesewas, ...changes }
  })
  for (const label of result.added) await logAuditEvent({ userId: by.userId, category: 'booking', action: 'booking.stop_added', targetType: 'booking', targetId: result.code, details: JSON.stringify({ stop: label }) })
  for (const label of result.removed) await logAuditEvent({ userId: by.userId, category: 'booking', action: 'booking.stop_removed', targetType: 'booking', targetId: result.code, details: JSON.stringify({ stop: label }) })
  await logAuditEvent({ userId: by.userId, category: 'booking', action: result.from === 'quoted' ? 'booking.requoted' : 'booking.quoted', targetType: 'booking', targetId: result.code, details: JSON.stringify({ from: result.from, totalPesewas: result.total, depositPesewas: result.deposit, validUntil: body.validUntil }) })
  return { result: result.from === 'quoted' ? 'quote updated' : 'quote sent', totalPesewas: result.total, depositPesewas: result.deposit }
}

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/**
 * Adds and takes off stops under the booking's lock (#376, D144). Refuses a
 * stop already on the booking, one to take off that isn't, taking off every
 * stop, and taking off a stop that holds a place (never on a request or a
 * quote). A stop taken off is never deleted (D88: booking lines are kept):
 * it is `cancelled` with no price and not asked, so no total, partner
 * answer or payout counts it, and the guest's page leaves it out.
 */
async function changeStops(tx: Tx, b: typeof booking.$inferSelect, all: Array<typeof bookingLine.$inferSelect>, added: NewStop[], remove: string[]) {
  if (!added.length && !remove.length) return { added: [] as string[], removed: [] as string[] }
  const lines = all.filter(l => l.status !== 'cancelled')
  const on = new Set(lines.map(l => l.productSlug))
  const gone = [...new Set(remove)]
  const notOn = gone.filter(p => !on.has(p))
  if (notOn.length) throw new BookingError(400, 'That stop is not on this booking.', { notOn })
  const twice = added.filter(a => on.has(a.productSlug) && !gone.includes(a.productSlug)).map(a => a.label)
  if (twice.length) throw new BookingError(400, `${twice.join(', ')} is already on this booking.`)
  if (lines.length - gone.length + added.length < 1) throw new BookingError(400, 'A booking needs at least one stop. Cancel it instead.')
  const goneLines = lines.filter(l => gone.includes(l.productSlug))
  if (goneLines.length) {
    const held = await tx.select({ id: hold.id }).from(hold).where(inArray(hold.bookingLineId, goneLines.map(l => l.id))).limit(1)
    if (held.length) throw new BookingError(409, 'That stop holds a place, so it can\'t be taken off here.')
    await tx.update(bookingLine).set({ status: 'cancelled', amountPesewas: null, unitPricePesewas: null, nightRates: null, asked: false, partnerDueAt: null })
      .where(inArray(bookingLine.id, goneLines.map(l => l.id)))
  }
  // One line per stop: a stop taken off earlier and added back takes its old line again, so a slug never has two rows
  const next = Math.max(-1, ...all.map(l => l.sortOrder)) + 1
  for (const [i, a] of added.entries()) {
    const before = all.find(l => l.productSlug === a.productSlug)
    if (before) await tx.update(bookingLine).set({ ...a, sortOrder: next + i, answeredAt: null, answeredBy: null, declineReason: null, partnerDueAt: null }).where(eq(bookingLine.id, before.id))
    else await tx.insert(bookingLine).values({ ...a, organizationId: b.organizationId, bookingId: b.id, sortOrder: next + i })
  }
  return { added: added.map(a => a.label), removed: goneLines.map(l => l.label) }
}
