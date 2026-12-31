import { z } from '../../../../../../shared/app/utils/zod'
import { requireDuty } from '../../../../utils/dutyRoster'
import { idParam } from '../../../../utils/tripDayInput'
import { toldByHand } from '../../../../utils/tripDrivers'

const body = z.object({ version: z.number().int().min(1) })

/** POST /api/trip-days/stops/:id/driver-told — somebody rang the guest with the driver as it is on screen (#1112): { version }; 409 when the driver has changed since. Sys-admins and the duty roster */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say which details the guest was given.' })
  await toldByHand(idParam(event), b.data.version, me.id)
  return { ok: true }
})
