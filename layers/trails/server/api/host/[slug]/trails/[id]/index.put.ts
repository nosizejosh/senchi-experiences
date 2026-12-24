import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { trailBody } from '../../../../../utils/trailBody'
import { saveTrailDraft } from '../../../../../utils/trailData'

/** PUT /api/host/:slug/trails/:id — save the draft (#128): guests see nothing until Publish. The host's owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  return await saveTrailDraft({ hostId: org.id }, getRouterParam(event, 'id') ?? '', await trailBody(event), { userId: user.id, org: org.slug! })
})
