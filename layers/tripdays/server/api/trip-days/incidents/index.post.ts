import { z } from '../../../../../shared/app/utils/zod'
import { INCIDENT_KINDS } from '../../../../shared/utils/runbooks'
import { requireDuty } from '../../../utils/dutyRoster'
import { openIncident } from '../../../utils/incidents'

const body = z.object({ line: z.uuid(), kind: z.enum(INCIDENT_KINDS), toldAt: z.iso.datetime().optional(), mine: z.boolean() })

/** POST /api/trip-days/incidents — something went wrong at a stop (#1113, D476): { line, kind, toldAt?, mine }. `mine`: whoever opens it has it; else whoever is on duty is called. The same one again is the one already open. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say which stop and what went wrong.' })
  const r = await openIncident(b.data, me.id)
  setResponseStatus(event, r.already ? 200 : 201)
  return r
})
