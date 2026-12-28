import { routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { sendPack } from '../../../../../../utils/packs'
import { requireScout } from '../../../../../../utils/scoutAccess'

/** POST /api/scout/:slug/prospects/:id/pack/send — sends a pack that has everything; 422 `incomplete` with what is `missing` (#1103, D444). Sent twice is sent once */
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  return await sendPack({ orgId: org.id, userId: user.id }, routeId(event))
})
