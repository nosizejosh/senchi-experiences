import { eq, sql } from 'drizzle-orm'
import { payment, paymentRefund } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { bookingMoney } from '../../shared/utils/payments'
import { changesUnsent } from './changesOwedBack'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * What the bank transfers recorded on a booking on credit add up to,
 * reversed ones left out and money paid back after a cancellation taken off
 * (#583, D254; #632, D287). The one place that sums them: every
 * money decision for a booking on credit adds this to what Paystack took
 * (settling, the pay link, the partner's yes, invoices, the booking page,
 * reminders), so no two places disagree on what is left.
 */
export async function transfersPesewas(db: Db | Tx, bookingId: string): Promise<number> {
  const [r] = (await db.execute(sql`select coalesce(sum(case direction when 'out' then -amount_pesewas else amount_pesewas end), 0)::int as n from bank_transfer where booking_id = ${bookingId}::uuid and status = 'received'`)).rows as Array<{ n: number }>
  return Number(r?.n ?? 0)
}

/** What a booking on credit has in, by Paystack and by bank, less what went or is going back, a cheaper weather change's refund nobody has sent yet included (#925) */
export async function receivedFor(db: Db | Tx, bookingId: string): Promise<number> {
  const [pays, refs] = [await db.select().from(payment).where(eq(payment.bookingId, bookingId)), await db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, bookingId))]
  const m = bookingMoney(pays, refs)
  return m.netPesewas - m.refundPendingPesewas - await changesUnsent(db, bookingId) + await transfersPesewas(db, bookingId)
}
