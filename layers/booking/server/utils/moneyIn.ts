import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'

export interface MoneyIn { bookingId: string, paidAt: Date, amountPesewas: number }

/**
 * What came in between two days (both included), as the monthly totals'
 * Takings count it (#802, D370): payments confirmed, by the day they were
 * paid, and companies' bank transfers, by the day they reached the account
 * (D319). A transfer reversed or paid back isn't one that came in. Refunds
 * are apart. For one host, or every host with null.
 */
export async function moneyIn(orgId: string | null, from: string, to: string): Promise<MoneyIn[]> {
  const r = await getAdminDB().execute(sql`
    select p.booking_id, p.paid_at as at, p.amount_pesewas from payment p
    where p.status = 'success' and p.paid_at >= ${`${from}T00:00:00Z`}::timestamptz and p.paid_at < ${`${to}T00:00:00Z`}::timestamptz + interval '1 day' ${orgId ? sql`and p.organization_id = ${orgId}::uuid` : sql``}
    union all
    select t.booking_id, t.received_on::timestamp at time zone 'UTC', t.amount_pesewas from bank_transfer t
    where t.status = 'received' and t.direction = 'in' and t.received_on between ${from}::date and ${to}::date ${orgId ? sql`and t.organization_id = ${orgId}::uuid` : sql``}`)
  return (r.rows as Array<{ booking_id: string, at: Date | string, amount_pesewas: number }>).map(x => ({ bookingId: x.booking_id, paidAt: new Date(x.at), amountPesewas: Number(x.amount_pesewas) }))
}

/** The day each booking's first money came in, for those whose first falls between two days: what 82Brands' margin is dated by (D188) */
export async function firstMoneyIn(from: string, to: string): Promise<Array<{ bookingId: string, paidAt: Date }>> {
  const r = await getAdminDB().execute(sql`
    select booking_id, min(at) as at from (
      select booking_id, paid_at as at from payment where status = 'success' and paid_at is not null
      union all select booking_id, received_on::timestamp at time zone 'UTC' from bank_transfer where status = 'received' and direction = 'in'
    ) x group by booking_id
    having min(at) >= ${`${from}T00:00:00Z`}::timestamptz and min(at) < ${`${to}T00:00:00Z`}::timestamptz + interval '1 day'`)
  return (r.rows as Array<{ booking_id: string, at: Date | string }>).map(x => ({ bookingId: x.booking_id, paidAt: new Date(x.at) }))
}
