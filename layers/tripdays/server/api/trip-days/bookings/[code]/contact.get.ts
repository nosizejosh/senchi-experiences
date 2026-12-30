import { requireDuty } from '../../../../utils/dutyRoster'
import { tripContact } from '../../../../utils/tripDayBoard'

/** GET /api/trip-days/bookings/:code/contact — the guest's name and number, only while the trip is yesterday, today or tomorrow (#1112). Sys-admins and the duty roster; who looked is kept (`looks.ts`) */
export default defineEventHandler(async (event) => {
  await requireDuty(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return tripContact(String(getRouterParam(event, 'code')).toUpperCase())
})
