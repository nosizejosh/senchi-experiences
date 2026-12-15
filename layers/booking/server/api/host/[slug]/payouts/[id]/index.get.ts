import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { payoutItems, PayoutError } from '../../../../../utils/payoutList'

/** GET /api/host/:slug/payouts/:id — one payout's stops (#46). The host's members, or a sys-admin */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  try {
    return { items: await payoutItems(access.org.id, routeId(event)) }
  }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
