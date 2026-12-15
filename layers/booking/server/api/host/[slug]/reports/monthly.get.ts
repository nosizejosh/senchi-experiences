import { z } from 'zod'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { monthSpan, totalsCsv } from '../../../../../shared/utils/totals'
import { monthlyTotals } from '../../../../utils/monthlyTotals'

const query = z.object({ from: z.string(), to: z.string(), format: z.enum(['json', 'csv']).default('json') })

/**
 * GET /api/host/:slug/reports/monthly?from=YYYY-MM&to=YYYY-MM&format=json|csv
 * — monthly totals by occasion (#47, D125; PRD Reports): bookings, guests,
 * takings, refunds, Paystack fees (estimate), partners owed and paid, and
 * what was kept. Totals only, never a guest's details; Finance copies them
 * into Money OS. At most 24 months. The host's members, or a sys-admin.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const q = query.safeParse(getQuery(event))
  const span = q.success ? monthSpan(q.data.from, q.data.to) : null
  if (!q.success || !span) throw createError({ statusCode: 400, statusMessage: 'Give from and to as YYYY-MM, from first, at most 24 months' })
  const rows = await monthlyTotals(access.org.id, span)
  setHeader(event, 'cache-control', 'private, no-store')
  if (q.data.format === 'csv') {
    setHeader(event, 'content-type', 'text/csv; charset=utf-8')
    setHeader(event, 'content-disposition', `attachment; filename="Monthly totals ${span.from} to ${span.to}.csv"`)
    return totalsCsv(rows)
  }
  return { ...span, rows }
})
