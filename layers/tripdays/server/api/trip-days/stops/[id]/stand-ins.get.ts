import { requireDuty } from '../../../../utils/dutyRoster'
import { dayStop } from '../../../../utils/dayStops'
import { standInsFor } from '../../../../utils/standIns'
import { idParam } from '../../../../utils/tripDayInput'

/** GET /api/trip-days/stops/:id/stand-ins — partners tried in person who could run this stop instead that day (#1112). Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  await requireDuty(event)
  const s = await dayStop(idParam(event))
  if (!s) throw createError({ statusCode: 404, statusMessage: 'Stop not found' })
  return { standIns: await standInsFor(s) }
})
