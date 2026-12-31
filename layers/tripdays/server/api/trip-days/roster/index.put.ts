import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { accraDay } from '../../../utils/dayStops'
import { rosterView, saveRoster } from '../../../utils/dutyRoster'

const body = z.object({ people: z.array(z.object({ userId: z.uuid(), phone: z.string().max(30), weekdays: z.array(z.number().int()).max(7) })).max(20), reason: z.string().max(400), basedOn: z.string().max(4000) })

/** PUT /api/trip-days/roster — the roster in its new order (#1112, D475): { people, reason, basedOn }. It decides who is called and who may open guests' numbers, so sys-admins with two-step sign-in; 409 when somebody changed it since */
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send everyone on duty, each with a number and their days, and why.' })
  await saveRoster(b.data, me.id)
  return rosterView(accraDay(), true)
})
