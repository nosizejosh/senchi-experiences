import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { checkDigests, digestDays, logState } from '../../../utils/activityLog'
import { tellActivityAlerts } from '../../../utils/activityAlerts'

/** POST /api/admin/activity/check — every day of the log checked against its digest now, not a part of them as at night (#1035, D425). Deletes nothing. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  await digestDays()
  const r = await checkDigests({ all: true })
  await tellActivityAlerts()
  return { ...r, ...await logState() }
})
