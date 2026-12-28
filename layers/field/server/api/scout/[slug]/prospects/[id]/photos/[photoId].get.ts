import { routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { sendFieldPhoto } from '../../../../../../../../files/server/utils/fieldPhoto'
import { photoOf } from '../../../../../../utils/packs'
import { requireScout } from '../../../../../../utils/scoutAccess'

/** GET /api/scout/:slug/prospects/:id/photos/:photoId — a photo of one of their own prospects (#1103, D444) */
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event)
  return await sendFieldPhoto(event, await photoOf({ orgId: org.id, userId: user.id }, routeId(event), routeId(event, 'photoId')))
})
