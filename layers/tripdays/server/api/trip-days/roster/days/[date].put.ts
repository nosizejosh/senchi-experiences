import { z } from '../../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { isIsoDate } from '../../../../../../catalogue/shared/utils/quote'
import { accraDay } from '../../../../utils/dayStops'
import { rosterView, saveDutyDay } from '../../../../utils/dutyRoster'

const body = z.object({ people: z.array(z.uuid()).max(20) })

/** PUT /api/trip-days/roster/days/:date — one day's own order (#1112, D475): { people }, by user, first called first; none goes back to the usual order. Sys-admins with two-step sign-in */
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const date = String(getRouterParam(event, 'date'))
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success || !isIsoDate(date) || date < accraDay()) throw createError({ statusCode: 400, statusMessage: 'Choose a day from today on, and who is on duty.' })
  await saveDutyDay(date, b.data.people, me.id)
  return rosterView(accraDay(), true)
})
