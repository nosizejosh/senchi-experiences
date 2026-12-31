import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { tipPage } from '../../../../utils/tips'

/** GET /api/admin/tips/:id — one tip, what it might be of what we know, and what it has earned. It says whether there is a phone, never what it is. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await tipPage(routeId(event))
})
