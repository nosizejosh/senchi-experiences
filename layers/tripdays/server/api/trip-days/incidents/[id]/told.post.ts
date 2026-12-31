import { z } from '../../../../../../shared/app/utils/zod'
import { requireDuty } from '../../../../utils/dutyRoster'
import { toldEarlier } from '../../../../utils/incidents'
import { idParam } from '../../../../utils/tripDayInput'

const body = z.object({ toldAt: z.iso.datetime() })

/** POST /api/trip-days/incidents/:id/told — when somebody first told us, if that was earlier than it says (#1113, D476): { toldAt }. The first response counts from it (R28). Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the time we were told.' })
  await toldEarlier(idParam(event), new Date(b.data.toldAt), me.id)
  return { ok: true }
})
