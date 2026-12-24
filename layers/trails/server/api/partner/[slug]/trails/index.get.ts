import { requirePartnerAccess } from '../../../../../../booking/server/utils/partnerPortal'
import { partnerTrails } from '../../../../utils/trailData'

/** GET /api/partner/:slug/trails — the partner's products that can carry a treasure trail, and how each stands (#128) */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { products: await partnerTrails(access.org.id), canEdit: access.canAnswer }
})
