import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { atlasLeadsOffice } from '../../../utils/atlasDiscovery'

/** GET /api/admin/atlas-leads — the leads waiting for a yes or no, the pages pasted, and this month and the last ones (#1111). Never a page's words, or anybody's. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  return await atlasLeadsOffice()
})
