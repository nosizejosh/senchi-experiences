import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { monthSpan } from '../../../../shared/utils/totals'
import { cardMonthsCsv } from '../../../../shared/utils/cardTotals'
import { cardMonthly } from '../../../utils/cardTotals'

const query = z.object({ from: z.string(), to: z.string(), format: z.enum(['json', 'csv']).default('json') })

/**
 * GET /api/admin/gift-cards/monthly?from=YYYY-MM&to=YYYY-MM&format=json|csv
 * — gift card totals by month for Finance's hub/experiences (#538, D170,
 * D227): sold, the taxes in sales, referral rewards, spent, refunded back,
 * refunded to buyers, expired with money on them, held at the month's end.
 * Totals only: never a code, a buyer or a guest. Sys-admins, at most 24 months.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const q = query.safeParse(getQuery(event))
  const span = q.success ? monthSpan(q.data.from, q.data.to) : null
  if (!q.success || !span) throw createError({ statusCode: 400, statusMessage: 'Give from and to as YYYY-MM, from first, at most 24 months' })
  const rows = await cardMonthly(span)
  setHeader(event, 'cache-control', 'private, no-store')
  if (q.data.format === 'csv') {
    setHeader(event, 'content-type', 'text/csv; charset=utf-8')
    setHeader(event, 'content-disposition', `attachment; filename="Gift cards ${span.from} to ${span.to}.csv"`)
    return cardMonthsCsv(rows)
  }
  return { ...span, rows }
})
