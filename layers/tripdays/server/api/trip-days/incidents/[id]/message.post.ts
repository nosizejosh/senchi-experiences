import { z } from '../../../../../../shared/app/utils/zod'
import { requireDuty } from '../../../../utils/dutyRoster'
import { messageGuest } from '../../../../utils/incidents'
import { idParam } from '../../../../utils/tripDayInput'

const body = z.object({ words: z.string().max(1000), key: z.uuid() })

/** POST /api/trip-days/incidents/:id/message — writes to the guest (#1113, D88): { words, key }. To that booking's own contact alone, whatever is sent here; the same key again sends nothing. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Write the message.' })
  return messageGuest(idParam(event), b.data.words, b.data.key, me.id)
})
