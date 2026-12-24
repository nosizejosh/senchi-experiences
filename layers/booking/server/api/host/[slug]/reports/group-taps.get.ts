import { z } from 'zod'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { monthSpan } from '../../../../../shared/utils/totals'
import { groupTaps } from '../../../../utils/groupTaps'

const query = z.object({ from: z.string(), to: z.string() })

/**
 * GET /api/host/:slug/reports/group-taps?from=YYYY-MM&to=YYYY-MM — how often
 * guests tapped Plan it with your group, by month and occasion (#320, D280).
 * Counts only: which booking or who tapped was never kept. At most 24 months.
 * The host's members, or a sys-admin.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const q = query.safeParse(getQuery(event))
  const span = q.success ? monthSpan(q.data.from, q.data.to) : null
  if (!span) throw createError({ statusCode: 400, statusMessage: 'Give from and to as YYYY-MM, from first, at most 24 months' })
  setHeader(event, 'cache-control', 'private, no-store')
  return { ...span, rows: await groupTaps(access.org.id, span) }
})
