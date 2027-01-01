import { z } from '../../../../../../../shared/app/utils/zod'
import { requireDuty } from '../../../../../../../tripdays/server/utils/dutyRoster'
import { idParam } from '../../../../../../../tripdays/server/utils/tripDayInput'
import { scoutIsSafe } from '../../../../../utils/checkIns'

/** POST /api/trip-days/field/check-ins/:id/safe — somebody reached a scout who hadn't checked out (#1108, D496): { note }, how they know. Nobody is called any more */
const body = z.object({ note: z.string().max(4000) })
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say how you know they are safe.' })
  await scoutIsSafe(idParam(event), b.data.note, me.id)
  return { ok: true }
})
