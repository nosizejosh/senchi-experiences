import { routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { takePackBack } from '../../../../../../utils/packs'
import { requireScout } from '../../../../../../utils/scoutAccess'

/** POST /api/scout/:slug/prospects/:id/pack/take-back — a sent pack can be changed again (#1103, D444) */
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  return await takePackBack({ orgId: org.id, userId: user.id }, routeId(event))
})
