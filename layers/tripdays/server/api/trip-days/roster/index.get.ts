import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { accraDay } from '../../../utils/dayStops'
import { requireDuty, rosterView } from '../../../utils/dutyRoster'

/** GET /api/trip-days/roster — who is on duty, in order, and the days with their own (#1112, D475). The duty roster reads names; numbers, and who could be added, only sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return rosterView(accraDay(), isSystemAdmin((me as { role?: string | null }).role))
})
