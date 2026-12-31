import { z } from '../../../../../../shared/app/utils/zod'
import { chaseByHand } from '../../../../utils/chasers'
import { requireDuty } from '../../../../utils/dutyRoster'
import { idParam } from '../../../../utils/tripDayInput'

const body = z.object({ what: z.enum(['partner', 'driver']) })

/** POST /api/trip-days/stops/:id/ask — asks whoever runs it again, for its yes or no or for its driver (#1112): { what }. To its own number and owners alone; 409 when there is nothing to ask or it was asked just now. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say what to ask for.' })
  return { result: await chaseByHand(idParam(event), b.data.what, me.id) }
})
