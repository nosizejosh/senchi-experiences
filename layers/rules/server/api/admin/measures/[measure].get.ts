import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { addDays } from '../../../../../catalogue/shared/utils/stayDates'
import { realDay } from '../../../../shared/measures/sums'
import { accraToday, measureSeries } from '../../../measures/series'
import { MEASURES } from '../../../measures/work'

const day = z.string().refine(realDay)
const query = z.object({ from: day.optional(), to: day.optional(), host: z.string().max(80).optional() })

/** GET /api/admin/measures/:measure?from&to&host — sys-admins only (#1087). One measure day by day, the last 90 by default, for the platform or one host */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const measure = getRouterParam(event, 'measure') ?? ''
  if (!Object.hasOwn(MEASURES, measure)) throw createError({ statusCode: 404, statusMessage: 'No such measure' })
  const q = query.safeParse(getQuery(event))
  if (!q.success) throw createError({ statusCode: 400, statusMessage: 'Give from and to as YYYY-MM-DD' })
  const to = q.data.to ?? accraToday()
  setHeader(event, 'cache-control', 'no-store')
  return measureSeries(measure, { from: q.data.from ?? addDays(to, -89), to, host: q.data.host })
})
