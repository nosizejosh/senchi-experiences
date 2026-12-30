import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { logState } from '../../../utils/activityLog'

/** GET /api/admin/activity/log — the state of the event log itself (#1035, D425): from when, how many, when it was last checked, and any day that isn't as it was written. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await logState()
})
