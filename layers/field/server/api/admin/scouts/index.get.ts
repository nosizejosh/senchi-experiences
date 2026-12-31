import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { scoutOffice } from '../../../utils/scoutOffice'

/** GET /api/admin/scouts — sys-admins only (#1102): areas, scouts, invitations and prospects */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await scoutOffice()
})
