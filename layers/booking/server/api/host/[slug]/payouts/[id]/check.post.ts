import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requirePayoutAccess } from '../../../../../utils/payoutAccess'
import { checkPayout, PayoutError } from '../../../../../utils/payoutList'

/**
 * POST /api/host/:slug/payouts/:id/check — asks Paystack where a pay-now
 * transfer stands and records it (#46): paid, failed (owed again) or still
 * going. The host's owners and admins, or a sys-admin. Moves no money.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePayoutAccess(event, { write: true })
  try {
    return await checkPayout(access.org.id, routeId(event), access.user.id)
  }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
