import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requirePayoutAccess } from '../../../../../utils/payoutAccess'
import { payoutCharges, payoutItems, PayoutError } from '../../../../../utils/payoutList'

/** GET /api/host/:slug/payouts/:id — one payout's stops (#46), and on a host's own the months of subscription it took (#731). The host's members, or a sys-admin */
export default defineEventHandler(async (event) => {
  const access = await requirePayoutAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  try {
    return { items: await payoutItems(access.org.id, routeId(event), access), charges: await payoutCharges(access.org.id, routeId(event)) }
  }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
