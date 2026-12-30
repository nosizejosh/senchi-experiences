import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { inbox } from '../../../approvals/approvals'

/** GET /api/admin/approvals — what waits for a yes, soonest to run out first, and the last answers (#1090, D451). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  return inbox(me.id)
})
