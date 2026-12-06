import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { booking, bookingLine } from '~~/server/database/schema'
import type { BookingStatus } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { splitPayment } from '../../../catalogue/shared/utils/quote'
import { BookingError } from './submitBooking'

export const quoteBody = z.object({
  /** A price for every stop on the booking, in pesewas; 0 for a stop that's included */
  lines: z.array(z.object({
    product: z.string().regex(/^[a-z0-9-]{2,80}$/),
    amountPesewas: z.number().int().min(0).max(100_000_000)
  })).min(1).max(20),
  /** The last day the guest can pay this quote (YYYY-MM-DD) */
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** What the guest reads with the quote: what's included, the plan for the day */
  note: z.string().trim().max(1000).optional()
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
 */
export async function sendQuote(code: string, body: QuoteBody, by: { userId: string, organizationId: string }) {
  const today = new Date().toISOString().slice(0, 10)
  const db = getAdminDB()
  const result = await db.transaction(async (tx) => {
    const [found] = await tx.select({ id: booking.id, organizationId: booking.organizationId }).from(booking).where(eq(booking.code, code)).limit(1)
    if (!found || found.organizationId !== by.organizationId) throw new BookingError(404, 'Booking not found')
    await tx.execute(sql`select id from booking where id = ${found.id}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    if (b!.status !== 'requested' && b!.status !== 'quoted') throw new BookingError(409, `Only a request can be quoted; this booking is ${b!.status}.`)
    if (body.validUntil < today) throw new BookingError(400, 'The quote can\'t run out before today.')
    if (body.validUntil > b!.onDate) throw new BookingError(400, 'The quote must run out on or before the day of the trip.')

    const lines = await tx.select().from(bookingLine).where(eq(bookingLine.bookingId, b!.id))
    const priced = new Map(body.lines.map(l => [l.product, l.amountPesewas]))
    const missing = lines.filter(l => !priced.has(l.productSlug)).map(l => l.productSlug)
    const extra = [...priced.keys()].filter(p => !lines.some(l => l.productSlug === p))
    if (missing.length || extra.length) throw new BookingError(400, 'Price every stop on the booking, and only those.', { missing, extra })
    const total = [...priced.values()].reduce((n, a) => n + a, 0)
    if (total <= 0) throw new BookingError(400, 'A quote needs a total above zero.')

    const policy = b!.policy
    const split = splitPayment(total, { date: b!.onDate, depositPercent: policy?.depositPercent ?? 100, balanceDaysBefore: policy?.balanceDaysBefore ?? null, today })
    for (const l of lines) {
      const amount = priced.get(l.productSlug)!
      await tx.update(bookingLine).set({ amountPesewas: amount, unitPricePesewas: null, status: 'quoted' }).where(eq(bookingLine.id, l.id))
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
    return { code: b!.code, from: b!.status as BookingStatus, total, deposit: split.depositPesewas }
  })
  await logAuditEvent({ userId: by.userId, category: 'booking', action: result.from === 'quoted' ? 'booking.requoted' : 'booking.quoted', targetType: 'booking', targetId: result.code, details: JSON.stringify({ from: result.from, totalPesewas: result.total, depositPesewas: result.deposit, validUntil: body.validUntil }) })
  return { result: result.from === 'quoted' ? 'quote updated' : 'quote sent', totalPesewas: result.total, depositPesewas: result.deposit }
}
