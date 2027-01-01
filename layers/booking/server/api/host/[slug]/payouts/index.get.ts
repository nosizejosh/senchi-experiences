import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requirePayoutAccess } from '../../../../utils/payoutAccess'
import { usePayoutService } from '../../../../../../payments/server/utils/payouts'
import { listPayouts, stopsWithoutRate } from '../../../../utils/payoutList'
import { hostPayoutDetails } from '../../../../utils/payoutDetails'
import { ownStops, paysOwnStops } from '../../../../utils/hostStops'
import { accraDate, listWeek } from '../../../../../shared/utils/payouts'
import { openShares } from '../../../../utils/splitCheckout'
import { hostRulesOverTime, rulesNow } from '~~/server/utils/ruleSettings'
import { PAYSTACK_RULES } from '../../../../../shared/utils/termsFeesRules'
import { HOST_CHARGE_RULES } from '../../../../../shared/utils/hostPayRules'
import { chargeMonths, subscriptionOwing } from '../../../../utils/hostCharges'
import { PARTNER_PAYOUT_RULES } from '../../../../../shared/utils/partnerPayoutRules'

/**
 * GET /api/host/:slug/payouts — the payout list (#46, D124): open and failed
 * payouts first, then the latest paid (partners' and affiliates', D228);
 * stops owed that have no rate; the host's partners and affiliates for
 * statements; the host's own stays and experiences, whose payee is the host
 * (#730, D328); scouts, on the platform organisation's own list, for sys-admins
 * alone (#1107, D503); and what this person may do. The host's
 * members, or a sys-admin. Net amounts, no guest details.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePayoutAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const [payouts, noRate, partners, affiliates, shares] = await Promise.all([
    listPayouts(access.org.id, access),
    stopsWithoutRate(access.org.id),
    getAdminDB().execute(sql`
      select o.id, o.name, (pp.payout_recipient_ref is not null) as "canTransfer",
        case when pp.payout_recipient_ref is not null then pp.payout_hint end as hint, (pp.payout_subaccount_ref is not null) as "canSplit",
        case when pp.payout_usable_from > now() then pp.payout_usable_from end as "usableFrom"
      from partnership pa join organization o on o.id = pa.partner_organization_id
      left join partner_profile pp on pp.organization_id = o.id
      where pa.host_organization_id = ${access.org.id}::uuid order by o.name`),
    // Affiliates with earnings on this host's bookings, or paid for tips from its list (#1374), for their statements (#533, D228)
    getAdminDB().execute(sql`
      select a.id, a.name, (a.payout_recipient_ref is not null) as "canTransfer"
      from affiliate a where exists (select 1 from affiliate_earning e join booking b on b.id = e.booking_id where e.affiliate_id = a.id and b.organization_id = ${access.org.id}::uuid)
        or exists (select 1 from tip_reward r join payout p on p.id = r.payout_id where p.affiliate_id = a.id and p.organization_id = ${access.org.id}::uuid)
      order by a.name`),
    openShares({ hostId: access.org.id })
  ])
  // Scouts, for their statements (#1107): 82Brands' own to read
  const scouts = access.scouts ? (await getAdminDB().execute(sql`select a.id, a.name from affiliate a where exists (select 1 from scout_pay_line l where l.affiliate_id = a.id and l.organization_id = ${access.org.id}::uuid) order by a.name`)).rows as { id: string, name: string }[] : []
  const sysAdmin = isSystemAdmin(access.user.role)
  const ownOn = await paysOwnStops(getAdminDB(), access.org.id)
  return {
    payouts,
    noRate,
    partners: partners.rows as { id: string, name: string, canTransfer: boolean, hint: string | null, canSplit: boolean, usableFrom: string | null }[],
    /** Paid to partners at checkout and on no payout yet (#67, D290) */
    shares,
    /** The host's own stops (#730): whether the list pays them, where to, and the ones whose day is over but whose money isn't settled */
    own: {
      id: access.org.id,
      on: ownOn,
      account: await hostPayoutDetails(access.org.id),
      /** What 82Brands charges this host now, and months of subscription no payout has covered yet (#731, D329) */
      charge: await rulesNow(HOST_CHARGE_RULES, access.org.id),
      /** Whether it was ever set: then bookings and months may carry something else than now */
      chargeChanged: (await hostRulesOverTime(HOST_CHARGE_RULES, access.org.id)).changes.length > 0,
      owingPesewas: await subscriptionOwing(getAdminDB(), access.org.id),
      /** Months still to come off, or written off (#806, D371); why, for sys-admins */
      months: (await chargeMonths(getAdminDB(), access.org.id)).map(({ writeOffReason, ...m }) => ({ ...m, ...(sysAdmin ? { writeOffReason } : {}) })),
      waiting: ownOn ? (await ownStops(getAdminDB(), access.org.id, listWeek(accraDate()).upTo)).waiting.map(({ bookingCode, label, onDate, why }) => ({ bookingCode, label, onDate, why })) : []
    },
    affiliates: affiliates.rows as { id: string, name: string, canTransfer: boolean }[],
    scouts,
    transfersOn: usePayoutService().enabled,
    /** Pay now's largest single transfer, System → Payments (#659, D12) */
    transferCapPesewas: (await rulesNow(PAYSTACK_RULES)).transferCapPesewas,
    /** System → Payments (#67): shares go out at checkout, while payouts are on */
    splitOn: usePayoutService().enabled && (await rulesNow(PARTNER_PAYOUT_RULES)).splitAtCheckout === 'on',
    // Marking paid: the host's owners and admins, or a sys-admin. Sending money from Paystack: a sys-admin (D12, D61)
    canMarkPaid: access.canEdit,
    canTransfer: sysAdmin
  }
})
