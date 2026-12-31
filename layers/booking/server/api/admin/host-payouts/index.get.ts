import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { usePayoutService } from '../../../../../payments/server/utils/payouts'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { accraDate, listWeek } from '../../../../shared/utils/payouts'
import { hostsSwitchedOn, ownStops } from '../../../utils/hostStops'

/**
 * GET /api/admin/host-payouts — sys-admins only (#730, D328): every host
 * 82Brands sells for, what it owes each for its own stops, whether it is paid
 * from the list and has an account, and how many stops wait for their money.
 * Amounts and names of businesses only.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const db = getAdminDB()
  const [rows, on, { waiting }] = await Promise.all([
    db.execute(sql`
      select o.id, o.name, o.slug, exists (select 1 from host_payout_account a where a.organization_id = o.id) as "accountSet",
        count(p.id)::int as payouts, coalesce(sum(p.amount_pesewas - p.withheld_pesewas - p.split_pesewas - p.charge_pesewas), 0)::int as "leftPesewas"
      from organization o left join payout p on p.organization_id = o.id and p.partner_organization_id = o.id and p.status <> 'paid' and p.amount_pesewas > 0
      where o.is_host and not o.is_platform group by o.id order by "leftPesewas" desc, o.name`),
    hostsSwitchedOn(db, null),
    ownStops(db, null, listWeek(accraDate()).upTo)
  ])
  return {
    on: usePayoutService().enabled,
    hosts: (rows.rows as { id: string, name: string, slug: string, accountSet: boolean, payouts: number, leftPesewas: number }[])
      .map(h => ({ ...h, on: on.has(h.id), waiting: waiting.filter(w => w.organizationId === h.id).length }))
  }
})
