import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { hostStay, listChannels } from '../../../../../../utils/hostChannels'

/** GET /api/host/:slug/products/:id/channels — a stay's channel calendars and its nights sold twice (#65, D323). Members read; the links we give channels go to owners and admins only */
export default defineEventHandler(async (event) => {
  const { org, canEdit } = await requireHostAccess(event)
  const stay = await hostStay(org.id, routeId(event))
  if (!stay) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  setHeader(event, 'cache-control', 'private, no-store')
  return { canEdit, ...await listChannels(stay, { links: canEdit }) }
})
