import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { guideOffice } from '../../../../utils/guide'

/** GET /api/admin/guide/:id — one atlas entry's page on the guide: its words, why it can't be on it, and how many wait (#1128). Never who they are. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await guideOffice(routeId(event))
})
