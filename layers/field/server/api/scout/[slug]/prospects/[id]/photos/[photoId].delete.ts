import { routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { removeFieldPhoto } from '../../../../../../utils/packs'
import { requireScout } from '../../../../../../utils/scoutAccess'

/** DELETE /api/scout/:slug/prospects/:id/photos/:photoId — takes a photo off, its copy too, until the pack is sent (#1103, D444) */
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  return await removeFieldPhoto({ orgId: org.id, userId: user.id }, routeId(event), routeId(event, 'photoId'))
})
