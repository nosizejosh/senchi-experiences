import { sql } from 'drizzle-orm'
import type { getAdminDB } from '~~/server/utils/db-admin'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * What the bank transfers recorded on a booking on credit add up to,
 * reversed ones left out and money paid back after a cancellation taken off
 * (#583, D254; #632, D282). The one place that sums them: every
 * money decision for a booking on credit adds this to what Paystack took
 * (settling, the pay link, the partner's yes, invoices, the booking page,
 * reminders), so no two places disagree on what is left.
 */
export async function transfersPesewas(db: Db | Tx, bookingId: string): Promise<number> {
  const [r] = (await db.execute(sql`select coalesce(sum(case direction when 'out' then -amount_pesewas else amount_pesewas end), 0)::int as n from bank_transfer where booking_id = ${bookingId}::uuid and status = 'received'`)).rows as Array<{ n: number }>
  return Number(r?.n ?? 0)
}
