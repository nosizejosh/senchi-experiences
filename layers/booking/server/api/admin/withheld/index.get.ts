import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { monthSpan } from '../../../../shared/utils/totals'
import { withheldCsv } from '../../../../shared/utils/withheld'
import { withheldMonthly } from '../../../utils/withheld'

const query = z.object({ from: z.string(), to: z.string(), format: z.enum(['json', 'csv']).default('json') })

/**
 * GET /api/admin/withheld?from=YYYY-MM&to=YYYY-MM&format=json|csv — what
 * 82Brands withheld each month, by payee, to remit to GRA by the 15th of the
 * next month (#555, D216). Sys-admins only. Payees and amounts, never a
 * guest or a booking. At most 24 months.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const q = query.safeParse(getQuery(event))
  const span = q.success ? monthSpan(q.data.from, q.data.to) : null
  if (!q.success || !span) throw createError({ statusCode: 400, statusMessage: 'Give from and to as YYYY-MM, from first, at most 24 months' })
  const months = await withheldMonthly(span)
  setHeader(event, 'cache-control', 'private, no-store')
  if (q.data.format === 'csv') {
    setHeader(event, 'content-type', 'text/csv; charset=utf-8')
    setHeader(event, 'content-disposition', `attachment; filename="Withholding tax ${span.from} to ${span.to}.csv"`)
    return withheldCsv(months)
  }
  return { ...span, months }
})
