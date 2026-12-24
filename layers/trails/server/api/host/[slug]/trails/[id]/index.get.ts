import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { trailForEditor } from '../../../../../utils/trailData'

/** GET /api/host/:slug/trails/:id — a product's treasure trail for the host's editor (#128): the draft, what guests see, what blocks publishing. `id` is the product's */
export default defineEventHandler(async (event) => {
  const { org, canEdit } = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await trailForEditor({ hostId: org.id }, getRouterParam(event, 'id') ?? '', { edit: canEdit, publish: canEdit })
})
