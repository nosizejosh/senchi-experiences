import { requireDuty } from '../../../../../tripdays/server/utils/dutyRoster'
import { fieldDesk } from '../../../utils/fieldReports'

/** GET /api/trip-days/field — who is out in the field, and what scouts reported (#1108, D495, D496). A sys-admin reads all of it; whoever is on duty what comes to duty, and what they were called about */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await fieldDesk(me)
})
