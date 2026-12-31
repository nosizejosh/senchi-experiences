import { requireDuty } from '../../../../utils/dutyRoster'
import { driverBody, idParam } from '../../../../utils/tripDayInput'
import { saveDriver } from '../../../../utils/tripDrivers'

/** PUT /api/trip-days/stops/:id/driver — who drives a pick-up (#1112): { name, phone, car }. The guest is sent it when the trip is today or tomorrow, else with R27's look. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  return saveDriver(idParam(event), await driverBody(event), { userId: me.id })
})
