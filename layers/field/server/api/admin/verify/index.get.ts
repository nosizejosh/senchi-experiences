import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { verifyOffice } from '../../../utils/verify'

/** GET /api/admin/verify — the packs that wait for a call, a test or a product, the longest first, and the last ones finished (#1106, D456). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await verifyOffice()
})
