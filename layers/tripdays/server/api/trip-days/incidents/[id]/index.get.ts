import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireDuty } from '../../../../utils/dutyRoster'
import { incidentView } from '../../../../utils/incidents'
import { idParam } from '../../../../utils/tripDayInput'

/** GET /api/trip-days/incidents/:id — one incident with its steps, what the guest can have and its log (#1113). The amounts are the booking's own. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return incidentView(idParam(event), { id: me.id, staff: isSystemAdmin((me as { role?: string | null }).role) })
})
