import { ruleLimits } from '../../../../../rules/server/utils/rulebook'
import { INCIDENT_LIST_DAYS, incidentLines } from '../../../utils/incidents'
import { requireDuty } from '../../../utils/dutyRoster'

/** GET /api/trip-days/incidents — every open incident, then those of the last 90 days (#1113): the stop and the booking's code, never a guest. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  await requireDuty(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { days: INCIDENT_LIST_DAYS, within: Number((await ruleLimits('R28')).minutes), incidents: await incidentLines(INCIDENT_LIST_DAYS) }
})
