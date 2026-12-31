import { requireDuty } from '../../../../utils/dutyRoster'
import { answerIncident } from '../../../../utils/incidents'
import { idParam } from '../../../../utils/tripDayInput'

/** POST /api/trip-days/incidents/:id/take — I've got it: the first response (R28, #1113). The first to say so has it. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  return answerIncident(idParam(event), me.id)
})
