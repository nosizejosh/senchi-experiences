import { and, eq, isNotNull, isNull, sql, type SQL } from 'drizzle-orm'
import { paymentRefund, stayOrder, stayOrderItem, weatherChange } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'
import type { RefundRow } from '../../shared/utils/payments'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * What cheaper weather changes still owe back on a booking paid in shares
 * (#642, D288), as refunds on their way: the shares are smaller already, and
 * the money waits for an owner or admin to send it (D104). Every sum of what
 * a payer has paid toward their share adds these to the booking's refunds, so
 * nobody is asked for less because of money that is going back to them.
 */
export async function changesOwedBack(db: Db | Tx, bookingId: string): Promise<RefundRow[]> {
  const rows = await db.select({ id: weatherChange.id, backs: weatherChange.backs }).from(weatherChange)
    .where(and(eq(weatherChange.bookingId, bookingId), eq(weatherChange.status, 'applied'), isNotNull(weatherChange.backs), isNull(weatherChange.refundSentAt)))
  return rows.flatMap(c => (c.backs ?? []).map(x => ({ paymentId: x.paymentId, amountPesewas: x.amountPesewas, status: 'pending', weatherChangeId: c.id })))
}

/** …and what they come to: money still in Paystack that isn't the booking's any more */
export const owedBackPesewas = async (db: Db | Tx, bookingId: string) => (await changesOwedBack(db, bookingId)).reduce((n, r) => n + r.amountPesewas, 0)

/**
 * What cheaper weather changes gave back on a booking not paid in shares
 * (#918, D391), sent or still waiting for an owner: it came off the price, so
 * it is no part of what was paid for the trip (`paidForTrip()`).
 */
export async function changesGaveBack(db: Db | Tx, bookingId: string): Promise<number> {
  const [r] = (await db.execute(sql`select coalesce(sum(back_pesewas), 0)::int as n from weather_change where booking_id = ${bookingId}::uuid and status = 'applied' and backs is null`)).rows as Array<{ n: number }>
  return Number(r!.n)
}

/**
 * What cheaper weather changes still owe back on a booking not paid in shares
 * (#925), as SQL for the booking whose id is `id`: not sent yet, or refused by
 * Paystack since, so still owed. Nothing once the booking has ended: its
 * cancellation decided what goes back. The one place that says it.
 */
export const unsentSql = (id: SQL) => sql`(coalesce((select sum(w.back_pesewas) from weather_change w join booking wb on wb.id = w.booking_id
    where w.booking_id = ${id} and w.status = 'applied' and w.backs is null and w.refund_sent_at is null and wb.status not in ('cancelled', 'refunded', 'expired')), 0)
  + coalesce((select sum(wr.amount_pesewas) from payment_refund wr join booking wb on wb.id = wr.booking_id
    where wr.booking_id = ${id} and wr.status = 'failed' and wr.weather_change_id is not null and wb.split is null and wb.status not in ('cancelled', 'refunded', 'expired')), 0))::int`

/**
 * …for one booking: on a company's credit it has left the booking already, as
 * a refund on its way has (D342), or an order would look covered by money that
 * is going back; and it isn't in hand when a new day is weighed against what
 * was paid (#999).
 */
export async function changesUnsent(db: Db | Tx, bookingId: string): Promise<number> {
  const [r] = (await db.execute(sql`select ${unsentSql(sql`${bookingId}::uuid`)} as n`)).rows as Array<{ n: number }>
  return Number(r!.n)
}

/**
 * Money already owed back when a booking is cancelled (#924, D392): it isn't
 * the trip's any more, so the terms keep none of it. By payment, as refunds on
 * their way:
 *
 * - what couldn't be done of the guest's in-stay orders, or they cancelled in
 *   time, and wasn't refunded (D312), from the payment that paid the order. Never into what
 *   its other things cost: a refund staff made by hand on that payment isn't
 *   linked to its item, and this is how it is known to have gone;
 * - what cheaper weather changes still owe: each payer's own when paid in
 *   shares (D288), else over the trip's payments, newest first, as sending it
 *   would (`sendChangeRefund()`), and one Paystack refused, from its payment.
 *
 * Not on a company's credit: there the company owes the charge its terms
 * keep, whatever came in (D287).
 */
export async function owedBackAlready(db: Db | Tx, b: { id: string, split: string | null, onCreditAt: Date | null }, of: { /** What a payment still has to refund */ refundable: (paymentId: string) => number, /** An amount over the trip's payments, newest first */ spread: (pesewas: number) => Array<{ id: string, amountPesewas: number }> }): Promise<Array<{ paymentId: string, amountPesewas: number }>> {
  if (b.onCreditAt) return []
  const items = await db.select({ paymentId: stayOrder.appliedPaymentId, status: stayOrderItem.status, refundId: stayOrderItem.refundId, amount: stayOrderItem.amountPesewas }).from(stayOrderItem)
    .innerJoin(stayOrder, eq(stayOrder.id, stayOrderItem.orderId))
    .where(and(eq(stayOrderItem.bookingId, b.id), eq(stayOrder.status, 'paid'), eq(stayOrder.onCredit, false), isNotNull(stayOrder.appliedPaymentId)))
  const orders = [...new Set(items.map(i => i.paymentId!))].map((paymentId) => {
    const mine = items.filter(i => i.paymentId === paymentId)
    const sum = (list: typeof mine) => list.reduce((n, i) => n + i.amount, 0)
    return { paymentId, amountPesewas: Math.min(sum(mine.filter(i => i.status === 'cant' && !i.refundId)), Math.max(0, of.refundable(paymentId) - sum(mine.filter(i => i.status !== 'cant')))) }
  })
  const [unsent] = b.split ? [{ n: 0 }] : (await db.execute(sql`select coalesce(sum(back_pesewas), 0)::int as n from weather_change where booking_id = ${b.id}::uuid and status = 'applied' and backs is null and refund_sent_at is null`)).rows as Array<{ n: number }>
  const refused = await db.select({ paymentId: paymentRefund.paymentId, amountPesewas: paymentRefund.amountPesewas }).from(paymentRefund)
    .where(and(eq(paymentRefund.bookingId, b.id), eq(paymentRefund.status, 'failed'), isNotNull(paymentRefund.weatherChangeId)))
  const changes = b.split ? await changesOwedBack(db, b.id) : of.spread(Number(unsent!.n)).map(x => ({ paymentId: x.id, amountPesewas: x.amountPesewas }))
  return [...changes, ...refused, ...orders].filter(x => x.amountPesewas > 0).map(x => ({ paymentId: x.paymentId, amountPesewas: x.amountPesewas }))
}
