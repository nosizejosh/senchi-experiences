import { requireDuty } from '../../../../utils/dutyRoster'
import { tripContact } from '../../../../utils/tripDayBoard'

/** GET /api/trip-days/bookings/:code/contact — the guest's name and number, from the day before the trip to the day after, or while an incident on it is open (#1112, #1113). Sys-admins and the duty roster; who looked is kept (`looks.ts`) */
export default defineEventHandler(async (event) => {
  await requireDuty(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return tripContact(String(getRouterParam(event, 'code')).toUpperCase())
})
