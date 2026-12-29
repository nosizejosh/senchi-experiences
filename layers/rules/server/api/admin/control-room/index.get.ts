import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { theControlRoom } from '../../../utils/controlRoom'

/** GET /api/admin/control-room — sys-admins only (#1088, D446). Every rule's number against its limit, the gates, the stop rules, this month's sales against break-even and each AI desk against its cap */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  return theControlRoom()
})
