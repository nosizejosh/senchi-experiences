import { z } from '../../../../../../shared/app/utils/zod'
import { requireDuty } from '../../../../utils/dutyRoster'
import { tickStep } from '../../../../utils/incidents'
import { idParam } from '../../../../utils/tripDayInput'

const body = z.object({ step: z.string().regex(/^[a-z0-9-]{1,40}$/), done: z.boolean() })

/** POST /api/trip-days/incidents/:id/steps — a step done, or not done after all (#1113): { step, done }. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say which step.' })
  await tickStep(idParam(event), b.data.step, b.data.done, me.id)
  return { ok: true }
})
