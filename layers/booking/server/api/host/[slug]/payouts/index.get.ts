import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { usePayoutService } from '../../../../../../payments/server/utils/payouts'
import { listPayouts, stopsWithoutRate } from '../../../../utils/payoutList'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { PAYSTACK_RULES } from '../../../../../shared/utils/termsFeesRules'

/**
 * GET /api/host/:slug/payouts — the payout list (#46, D124): open and failed
 * payouts first, then the latest paid (partners' and affiliates', D228);
 * stops owed that have no rate; the host's partners and affiliates for
 * statements; and what this person may do. The host's
 * members, or a sys-admin. Net amounts, no guest details.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const [payouts, noRate, partners, affiliates] = await Promise.all([
    listPayouts(access.org.id),
    stopsWithoutRate(access.org.id),
    getAdminDB().execute(sql`
      select o.id, o.name, (pp.payout_recipient_ref is not null) as "canTransfer"
      from partnership pa join organization o on o.id = pa.partner_organization_id
      left join partner_profile pp on pp.organization_id = o.id
      where pa.host_organization_id = ${access.org.id}::uuid order by o.name`),
    // Affiliates with earnings on this host's bookings, for their statements (#533, D228)
    getAdminDB().execute(sql`
      select a.id, a.name, (a.payout_recipient_ref is not null) as "canTransfer"
      from affiliate a where exists (select 1 from affiliate_earning e join booking b on b.id = e.booking_id where e.affiliate_id = a.id and b.organization_id = ${access.org.id}::uuid)
      order by a.name`)
  ])
  const sysAdmin = isSystemAdmin(access.user.role)
  return {
    payouts,
    noRate,
    partners: partners.rows as { id: string, name: string, canTransfer: boolean }[],
    affiliates: affiliates.rows as { id: string, name: string, canTransfer: boolean }[],
    transfersOn: usePayoutService().enabled,
    /** Pay now's largest single transfer, System → Payments (#659, D12) */
    transferCapPesewas: (await rulesNow(PAYSTACK_RULES)).transferCapPesewas,
    // Marking paid: the host's owners and admins, or a sys-admin. Sending money from Paystack: a sys-admin (D12, D61)
    canMarkPaid: access.canEdit,
    canTransfer: sysAdmin
  }
})
