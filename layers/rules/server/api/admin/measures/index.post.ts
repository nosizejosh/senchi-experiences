import { z } from '../../../../../shared/app/utils/zod'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { daysBetween } from '../../../../../booking/shared/utils/payouts'
import { addDays } from '../../../../../catalogue/shared/utils/stayDates'
import { realDay } from '../../../../shared/measures/sums'
import { AGAIN_MAX } from '../../../../shared/utils/rulebook'
import { accraToday, MEASURES_DAILY, type MeasuresJob } from '../../../measures/series'

const day = z.string().refine(realDay)
const body = z.object({ from: day, to: day })

/**
 * POST /api/admin/measures — sys-admins only (#1087). Asks for the measures
 * over dates to be worked out again for each day from `from` to `to` (up to
 * yesterday, as many days as a night may): for a correction older than the
 * night looks back. The night's own job does it, in its turn, so it answers
 * at once (202) with the job's id. Changes no money.
 */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success || b.data.from > b.data.to) throw createError({ statusCode: 400, statusMessage: 'Give from and to as days, YYYY-MM-DD, from first' })
  if (b.data.to > addDays(accraToday(), -1)) throw createError({ statusCode: 400, statusMessage: 'Up to yesterday: today isn\'t over' })
  if (daysBetween(b.data.from, b.data.to) > AGAIN_MAX) throw createError({ statusCode: 400, statusMessage: `At most ${AGAIN_MAX + 1} days at once` })
  const job = await (await usePgBoss()).send(MEASURES_DAILY, { ...b.data, userId: user.id } satisfies MeasuresJob)
  setResponseStatus(event, 202)
  return { job, days: daysBetween(b.data.from, b.data.to) + 1 }
})
