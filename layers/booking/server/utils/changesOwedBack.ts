import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { weatherChange } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'
import type { RefundRow } from '../../shared/utils/payments'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * What cheaper weather changes still owe back on a booking paid in shares
 * (#642, D294), as refunds on their way: the shares are smaller already, and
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
