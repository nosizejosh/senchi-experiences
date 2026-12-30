import { requireDuty } from '../../../../utils/dutyRoster'
import { reopenIncident } from '../../../../utils/incidents'
import { idParam } from '../../../../utils/tripDayInput'

/** POST /api/trip-days/incidents/:id/reopen — opens a closed incident again (#1113). Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  await reopenIncident(idParam(event), me.id)
  return { ok: true }
})
