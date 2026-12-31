import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { prospectOf } from '../../../../../utils/prospects'
import { requireScout } from '../../../../../utils/scoutAccess'

/** GET /api/scout/:slug/prospects/:id — one of the scout's own, as it is now (#1102); 404 for anyone else's */
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event)
  return await prospectOf({ orgId: org.id, userId: user.id }, routeId(event))
})
