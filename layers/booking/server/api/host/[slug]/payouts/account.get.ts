import { eq } from 'drizzle-orm'
import { user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { usePayoutService } from '../../../../../../payments/server/utils/payouts'
import { PARTNER_PAYOUT_RULES } from '../../../../../shared/utils/partnerPayoutRules'
import { hostPayoutDetails } from '../../../../utils/payoutDetails'

/**
 * GET /api/host/:slug/payouts/account — where the host is paid for its own
 * stays and experiences (#730, D328): the network and last three digits, when
 * it changed, and whether this person may change it. The host's members and
 * sys-admins. Never a number, a name or Paystack's code.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const [me] = await getAdminDB().select({ on: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, access.user.id)).limit(1)
  return {
    ...await hostPayoutDetails(access.org.id),
    on: usePayoutService().enabled,
    canEdit: access.role === 'owner' || access.role === 'admin',
    twoStep: !!me?.on,
    holdHours: (await rulesNow(PARTNER_PAYOUT_RULES)).changeHoldHours
  }
})
