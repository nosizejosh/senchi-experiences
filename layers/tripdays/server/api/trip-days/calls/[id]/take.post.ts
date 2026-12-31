import { takeCall } from '../../../../utils/dutyCalls'
import { requireDuty } from '../../../../utils/dutyRoster'
import { idParam } from '../../../../utils/tripDayInput'

/** POST /api/trip-days/calls/:id/take — I've got it (#1112, D475): nobody else is called. Says who has it when somebody was first. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  return takeCall(idParam(event), me.id, 'page')
})
