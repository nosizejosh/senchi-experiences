import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { hostGate } from '../../../../../../utils/hostGate'

/** GET /api/host/:slug/products/:id/gate — where guests meet, for the product's page (#1307, D484): its own gate, or its partner's. The host's members */
export default defineEventHandler(async (event) => {
  const { org } = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await hostGate(org.id, routeId(event))
})
