import { sql } from 'drizzle-orm'
import type { getAdminDB } from '~~/server/utils/db-admin'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * What 82Brands has paid one payee this calendar year, for the withholding
 * threshold (#549, D216; one threshold for both paths, #568, D225): a partner
 * organisation's paid payouts from every host plus the paid earnings of any
 * affiliate that is that organisation, or, for an affiliate that is a person,
 * its own paid earnings. Affiliates paid on the payout list (#533, D228) count
 * as their payouts, never also as the earnings on them. Amounts are what was due, before withholding.
 * `exceptPayoutId` leaves out the payout being worked out.
 */
export async function payeeYear(db: Db | Tx, payee: { partnerId?: string | null, affiliateId?: string | null }, exceptPayoutId: string | null = null): Promise<number> {
  const partner = payee.partnerId ?? null
  const aff = payee.affiliateId ?? null
  const [row] = (await db.execute(sql`
    select (
      -- Paid payouts to the partner, or to an affiliate that is this partner or this affiliate (#533, D228)
      (select coalesce(sum(o.amount_pesewas), 0) from payout o left join affiliate oa on oa.id = o.affiliate_id
        where o.status = 'paid' and (${exceptPayoutId}::uuid is null or o.id <> ${exceptPayoutId}::uuid) and o.paid_at >= date_trunc('year', now())
          and ((${partner}::uuid is not null and (o.partner_organization_id = ${partner}::uuid or oa.partner_organization_id = ${partner}::uuid)) or o.affiliate_id = ${aff}::uuid))
      -- Earnings marked paid by hand, not on a payout (a payout's earnings count once, as the payout)
      + (select coalesce(sum(e.amount_pesewas), 0) from affiliate_earning e join affiliate a on a.id = e.affiliate_id
        where e.status = 'paid' and e.payout_id is null and e.paid_at >= date_trunc('year', now())
          and ((${partner}::uuid is not null and a.partner_organization_id = ${partner}::uuid) or e.affiliate_id = ${aff}::uuid))
    )::int as year`)).rows as Array<{ year: number }>
  return Number(row?.year ?? 0)
}
