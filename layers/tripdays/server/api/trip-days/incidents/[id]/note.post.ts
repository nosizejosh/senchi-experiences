import { z } from '../../../../../../shared/app/utils/zod'
import { requireDuty } from '../../../../utils/dutyRoster'
import { addNote } from '../../../../utils/incidents'
import { idParam } from '../../../../utils/tripDayInput'

const body = z.object({ note: z.string().max(2000) })

/** POST /api/trip-days/incidents/:id/note — what happened, in a few words (#1113): { note }. Kept beside the log, never in it. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Write what happened.' })
  await addNote(idParam(event), b.data.note, me.id)
  return { ok: true }
})
