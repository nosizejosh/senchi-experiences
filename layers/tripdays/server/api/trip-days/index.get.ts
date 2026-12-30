import { requireDuty } from '../../utils/dutyRoster'
import { tripDayBoard } from '../../utils/tripDayBoard'

/** GET /api/trip-days — today's and tomorrow's trips across every host, for whoever is on duty (#1112, D474). Sys-admins and the duty roster; no guest's surname or number */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return tripDayBoard(me.id)
})
