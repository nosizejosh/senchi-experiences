import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { usePayoutService } from '../../../../../../payments/server/utils/payouts'
import { listPayouts, stopsWithoutRate } from '../../../../utils/payoutList'

/**
 * GET /api/host/:slug/payouts — the payout list (#46, D124): open and failed
 * payouts first, then the latest paid; stops owed that have no rate; the
 * host's partners for statements; and what this person may do. The host's
 * members, or a sys-admin. Net amounts, no guest details.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const [payouts, noRate, partners] = await Promise.all([
    listPayouts(access.org.id),
    stopsWithoutRate(access.org.id),
    getAdminDB().execute(sql`
      select o.id, o.name, (pp.payout_recipient_ref is not null) as "canTransfer"
      from partnership pa join organization o on o.id = pa.partner_organization_id
      left join partner_profile pp on pp.organization_id = o.id
      where pa.host_organization_id = ${access.org.id}::uuid order by o.name`)
  ])
  const sysAdmin = isSystemAdmin(access.user.role)
  return {
    payouts,
    noRate,
    partners: partners.rows as { id: string, name: string, canTransfer: boolean }[],
    transfersOn: usePayoutService().enabled,
    // Marking paid: the host's owners and admins, or a sys-admin. Sending money from Paystack: a sys-admin (D12, D61)
    canMarkPaid: access.canEdit,
    canTransfer: sysAdmin
  }
})
