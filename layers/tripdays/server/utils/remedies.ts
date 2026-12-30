import { and, eq, sql } from 'drizzle-orm'
import { booking, bookingLine } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { previewCancel } from '../../../booking/server/utils/cancelBooking'
import { changeOffers } from '../../../booking/server/utils/weatherChanges'
import { departuresWithRoom } from '../../../booking/server/utils/weatherPlans'
import { BookingError } from '../../../booking/server/utils/submitBooking'
import { splitRefund, type CancelPayment } from '../../../booking/shared/utils/cancel'
import { tripTotal } from '../../../booking/shared/utils/payments'
import { formatCedis as cedisOrNone } from '../../../catalogue/shared/utils/money'
import { paidForStop } from '../../shared/utils/paidForStop'
import type { IncidentKind } from '../../shared/utils/runbooks'
import { accraDay, accraMinute, minutesOf, type DayStop } from './dayStops'

/**
 * What a guest can have when a trip goes wrong (#1113, D477). **Every amount
 * is the booking layer's own**: `previewCancel()` for what their terms give
 * back or everything they paid, `paidForStop()` for what they paid for one
 * stop, `changeOffers()` for another day or another stop in bad weather.
 * Nothing here moves money. What the terms allow is done on the booking's own
 * page, with two-step sign-in; anything more is asked for and waits for
 * somebody else's yes (D451).
 */
export interface Remedy {
  key: 'own_terms' | 'everything' | 'another_day' | 'later' | 'weather' | 'this_stop' | 'more'
  title: string
  says: string
  amountPesewas: number | null
  /** Beyond the terms: asked for here, up to this much, and approved by somebody else */
  askUpTo: number | null
  /** Where it is done: the booking's own page */
  onBooking: boolean
}
const formatCedis = (n: number) => cedisOrNone(n) ?? 'GH₵0'
/** A partner or the weather stopped the day: the guest chooses everything back or another day free (PRD, Changes and cancellations) */
const NOT_THEIRS: IncidentKind[] = ['partner_no_show', 'vehicle_breakdown', 'weather']

type Preview = Awaited<ReturnType<typeof previewCancel>>
async function preview(code: string, why: 'guest' | 'full_refund', hostId: string): Promise<{ p: Preview | null, cant: string | null }> {
  try { return { p: await previewCancel(code, why, hostId), cant: null } }
  catch (e) {
    if (e instanceof BookingError) return { p: null, cant: e.message }
    throw e
  }
}

export async function remediesFor(s: DayStop, kind: IncidentKind, now = new Date()): Promise<Remedy[]> {
  const db = getAdminDB()
  const [row] = await db.select({ b: booking, l: bookingLine }).from(bookingLine).innerJoin(booking, eq(booking.id, bookingLine.bookingId)).where(and(eq(bookingLine.id, s.lineId), eq(booking.id, s.bookingId))).limit(1)
  if (!row) return []
  const { b, l } = row
  const out: Remedy[] = []
  const whole = await preview(b.code, 'full_refund', s.hostId)
  const canCancel = !!whole.p?.cancellable
  const back = whole.p?.refundPesewas ?? 0
  const invoice = b.onCreditAt ? ' It is on a company\'s account, so what they owe changes too: the booking\'s page shows it.' : ''

  if (NOT_THEIRS.includes(kind)) {
    if (['confirmed', 'balance_due', 'paid'].includes(b.status) && s.onDate >= accraDay(now)) out.push({ key: 'another_day', title: 'Another day, at no extra cost', says: 'The whole trip moves. On the booking\'s page choose Change the date, and tick Keep today\'s price.', amountPesewas: 0, askUpTo: null, onBooking: true })
    if (canCancel) out.push({ key: 'everything', title: `Everything back: ${formatCedis(back)}`, says: `The whole trip is cancelled and all they paid goes back. On the booking's page choose Cancel, then Give everything back.${invoice}`, amountPesewas: back, askUpTo: null, onBooking: true })
  }
  if (kind === 'weather' && s.onDate > accraDay(now) && l.productId) {
    const o = await changeOffers(b.id, { product: l.productSlug, day: l.day }, now).catch(() => null)
    const costs = (d: number) => d > 0 ? `${formatCedis(d)} more` : d < 0 ? `${formatCedis(-d)} back` : 'the same price'
    const words = [o?.nextDay ? `the next day, ${costs(o.nextDay.differencePesewas)}` : null, ...(o?.swaps ?? []).map(x => `${x.label} instead, ${costs(x.differencePesewas)}`)].filter(Boolean)
    if (words.length) out.push({ key: 'weather', title: 'Only this stop changes', says: `The guest chooses on their booking page: ${words.join('; ')}.`, amountPesewas: null, askUpTo: null, onBooking: false })
  }
  if (kind === 'late_guest') {
    if (l.productId && s.onDate === accraDay(now)) {
      const places = l.units ?? 1
      const later = (await departuresWithRoom(l.productId, s.onDate, places, l.id)).filter(d => d.room && (minutesOf(d.time) ?? 0) > accraMinute(now) && d.time !== s.startTime).map(d => d.time)
      out.push({ key: 'later', title: later.length ? `A later start: ${later.join(', ')}` : 'No later start with room today', says: later.length ? 'There is room now; nothing is held. Agree it with the partner on the phone.' : 'Ask the partner whether they will wait.', amountPesewas: null, askUpTo: null, onBooking: false })
    }
    const own = await preview(b.code, 'guest', s.hostId)
    if (own.cant) out.push({ key: 'own_terms', title: 'What their terms give back', says: own.cant, amountPesewas: null, askUpTo: null, onBooking: true })
    else if (own.p?.cancellable) out.push({ key: 'own_terms', title: `Their own terms, if they cancel today: ${formatCedis(own.p.refundPesewas)} back`, says: `${formatCedis(own.p.keptPesewas)} is kept. This cancels the whole trip, not one stop.${invoice}`, amountPesewas: own.p.refundPesewas, askUpTo: null, onBooking: true })
  }
  // Beyond the terms, whatever went wrong: somebody else says yes
  if (back > 0) {
    const [{ orders }] = (await db.execute(sql`select coalesce(sum(amount_pesewas) filter (where stay_order_id is not null and status = 'accepted'), 0)::int as orders from booking_line where booking_id = ${b.id}::uuid`)).rows as [{ orders: number }]
    const stop = Math.min(back, paidForStop({ amountPesewas: l.amountPesewas }, { totalPesewas: tripTotal(b), discountPesewas: b.discountPesewas, ordersPesewas: orders - b.inStayPesewas, onDate: b.onDate }, accraDay(now)))
    if (stop > 0 && kind !== 'late_guest') out.push({ key: 'this_stop', title: `Only this stop back: ${formatCedis(stop)}`, says: 'What they paid for it. The rest of the trip goes on. Somebody else approves it first.', amountPesewas: stop, askUpTo: back, onBooking: false })
    else out.push({ key: 'more', title: 'Something to make up for it', says: `Up to ${formatCedis(back)}, all that they have paid. Somebody else approves it first.`, amountPesewas: null, askUpTo: back, onBooking: false })
  }
  else if (b.onCreditAt) out.push({ key: 'more', title: 'Nothing has been paid here to give back', says: 'It is on a company\'s account. Agree what comes off their invoice, and change it on the company\'s page.', amountPesewas: null, askUpTo: null, onBooking: false })
  return out
}

/** Which payments an amount would come back from, the newest first, as the booking layer spreads any refund */
export async function refundParts(code: string, hostId: string, amountPesewas: number): Promise<Array<{ reference: string, amountPesewas: number }>> {
  const { p, cant } = await preview(code, 'full_refund', hostId)
  if (!p || cant) throw createError({ statusCode: 409, statusMessage: cant ?? 'Nothing can go back on this booking.' })
  if (amountPesewas > p.refundPesewas) throw createError({ statusCode: 422, statusMessage: `At most ${formatCedis(p.refundPesewas)}: all that they have paid and not had back.` })
  const payments: CancelPayment[] = p.perPayment.map(x => ({ id: x.reference, reference: x.reference, paidAt: null, refundable: x.amountPesewas }))
  return splitRefund(amountPesewas, payments).filter(x => x.amountPesewas > 0).map(({ reference, amountPesewas: part }) => ({ reference, amountPesewas: part }))
}
