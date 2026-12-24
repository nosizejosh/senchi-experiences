import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { listFounding } from '../../../utils/founding'

/** GET /api/admin/founding-codes — founding guests' invitations, the bookings that used them and the stays taken (#65, D282). Sys-admins only */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await listFounding()
})
