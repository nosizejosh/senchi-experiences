import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { daysBetween } from '../../../../../booking/shared/utils/payouts'
import { addDays } from '../../../../../catalogue/shared/utils/stayDates'
import { trace } from '../../../../../activity/server/utils/trace'
import { AGAIN_MAX } from '../../../../shared/utils/rulebook'
import { accraToday, workOut } from '../../../measures/series'

const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
const body = z.object({ from: day, to: day })

/**
 * POST /api/admin/measures — sys-admins only (#1087). Works the measures over
 * dates out again for each day from `from` to `to` (up to yesterday, and as
 * many days at once as a night may), and how things stand now. For a
 * correction older than the nightly run looks back. Changes no money.
 */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success || b.data.from > b.data.to) throw createError({ statusCode: 400, statusMessage: 'Give from and to as YYYY-MM-DD, from first' })
  if (b.data.to > addDays(accraToday(), -1)) throw createError({ statusCode: 400, statusMessage: 'Up to yesterday: today isn\'t over' })
  if (daysBetween(b.data.from, b.data.to) > AGAIN_MAX) throw createError({ statusCode: 400, statusMessage: `At most ${AGAIN_MAX + 1} days at once` })
  const [dates, now] = [await workOut(b.data), await workOut({ ...b.data, now: true })]
  await trace({ action: 'rules.measured', category: 'settings', level: 'platform', userId: user.id, facts: { days: dates.days, items: dates.kept + now.kept, skipped: dates.failed.length + now.failed.length, byHand: true } })
  return { ok: !dates.failed.length && !now.failed.length, days: dates.days, answers: dates.kept + now.kept, failed: [...dates.failed, ...now.failed] }
})
