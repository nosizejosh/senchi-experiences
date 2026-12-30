import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { verifyPage } from '../../../../utils/verify'

/** GET /api/admin/verify/:id — one pack with the call's script, the test's checklist and, once it passed, the agreements it can go under. Never its contact: that is a tap that is written down (D455) */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await verifyPage(routeId(event), me.id)
})
