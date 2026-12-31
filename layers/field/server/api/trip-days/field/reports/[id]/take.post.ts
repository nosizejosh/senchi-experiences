import { requireDuty } from '../../../../../../../tripdays/server/utils/dutyRoster'
import { idParam } from '../../../../../../../tripdays/server/utils/tripDayInput'
import { takeReport } from '../../../../../utils/fieldReports'

/** POST /api/trip-days/field/reports/:id/take — I've got it (#1108): the clock stops and nobody else is called */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  return await takeReport(idParam(event), me)
})
