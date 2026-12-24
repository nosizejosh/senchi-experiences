import { requirePartnerAccess } from '../../../../../../../booking/server/utils/partnerPortal'
import { trailBody } from '../../../../../utils/trailBody'
import { saveTrailDraft } from '../../../../../utils/trailData'

/** PUT /api/partner/:slug/trails/:id — the partner saves its draft (#128); the host publishes it. Owners and admins */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event, { answer: true })
  return await saveTrailDraft({ partnerId: access.org.id }, getRouterParam(event, 'id') ?? '', await trailBody(event), { userId: access.user.id, org: access.org.slug! })
})
