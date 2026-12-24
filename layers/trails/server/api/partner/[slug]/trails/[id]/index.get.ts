import { requirePartnerAccess } from '../../../../../../../booking/server/utils/partnerPortal'
import { trailForEditor } from '../../../../../utils/trailData'

/** GET /api/partner/:slug/trails/:id — the trail on one of the partner's own products (#128). `id` is the product's */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await trailForEditor({ partnerId: access.org.id }, getRouterParam(event, 'id') ?? '', { edit: access.canAnswer, publish: false })
})
