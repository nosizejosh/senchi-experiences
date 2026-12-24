import { eq } from 'drizzle-orm'
import { user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { usePayoutService } from '../../../../../payments/server/utils/payouts'
import { PARTNER_PAYOUT_RULES } from '../../../../shared/utils/partnerPayoutRules'
import { requirePartnerAccess } from '../../../utils/partnerPortal'
import { payoutDetails } from '../../../utils/payoutDetails'

/**
 * GET /api/partner/:slug/payout-details — where the partner is paid (#67,
 * D290): the network and last three digits, when it changed, and whether this
 * person may change it. The partner's members and sys-admins. Never a number,
 * a name or Paystack's codes.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const [me] = await getAdminDB().select({ on: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, access.user.id)).limit(1)
  return {
    ...await payoutDetails(access.org.id),
    /** Payouts through Paystack are switched on; off, partners are paid by hand and nothing is set here */
    on: usePayoutService().enabled,
    canEdit: access.canAnswer,
    twoStep: !!me?.on,
    holdHours: (await rulesNow(PARTNER_PAYOUT_RULES)).changeHoldHours
  }
})
