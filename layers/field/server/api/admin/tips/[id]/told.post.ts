import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { toldThem } from '../../../../utils/tips'

/** POST /api/admin/tips/:id/told — we told the business how we heard of it (D507). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await toldThem(me.id, routeId(event))
})
