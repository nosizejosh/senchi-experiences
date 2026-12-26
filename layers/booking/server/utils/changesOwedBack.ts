import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { weatherChange } from '~~/server/database/schema'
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
 * …and of it, what hasn't been sent (#925): on a company's credit it has left
 * the booking already, as a refund on its way has (D342), or an order would
 * look covered by money that is going back. Nothing once the booking has
 * ended: its cancellation decided what goes back.
 */
export async function changesUnsent(db: Db | Tx, bookingId: string): Promise<number> {
  const [r] = (await db.execute(sql`select coalesce(sum(w.back_pesewas), 0)::int as n from weather_change w join booking b on b.id = w.booking_id
    where w.booking_id = ${bookingId}::uuid and w.status = 'applied' and w.backs is null and w.refund_sent_at is null and b.status not in ('cancelled', 'refunded', 'expired')`)).rows as Array<{ n: number }>
  return Number(r!.n)
}
