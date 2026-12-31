import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { scoutPayOffice } from '../../../utils/scoutPayRead'

/** GET /api/admin/scout-pay — each scout, what they are owed and what earned it (#1107, D503). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await scoutPayOffice()
})
