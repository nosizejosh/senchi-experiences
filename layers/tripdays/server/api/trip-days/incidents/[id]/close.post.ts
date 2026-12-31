import { z } from '../../../../../../shared/app/utils/zod'
import { INCIDENT_FAULTS } from '../../../../../shared/utils/runbooks'
import { requireDuty } from '../../../../utils/dutyRoster'
import { closeIncident } from '../../../../utils/incidents'
import { idParam } from '../../../../utils/tripDayInput'

const body = z.object({ fault: z.enum(INCIDENT_FAULTS), outcome: z.string().max(1000) })

/** POST /api/trip-days/incidents/:id/close — closes it: { fault, outcome }, whose doing it was and what it came to (#1113). Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say whose doing it was, and what it came to.' })
  await closeIncident(idParam(event), b.data, me.id)
  return { ok: true }
})
