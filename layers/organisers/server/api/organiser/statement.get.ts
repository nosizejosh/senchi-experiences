import { requireAuth } from '~~/server/utils/auth'
import { textPdf } from '~~/server/utils/simplePdf'
import { affiliateStatement } from '../../../../booking/server/utils/payoutList'
import { statementLines, statementMonth } from '../../../../booking/shared/utils/payouts'
import { organiserOf } from '../../utils/organiserData'
import { shareRowOf } from '../../utils/organiserEarnings'

/**
 * GET /api/organiser/statement?month=YYYY-MM — the signed-in organiser's own
 * monthly statement as a PDF (#992, D429), the one affiliates have (D228),
 * over every host. Booking codes only, never a guest. 401 signed out, 403 for
 * anyone not approved, 404 for a month with nothing earned.
 */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const { mine } = await organiserOf(user.id)
  if (mine?.status !== 'approved') throw createError({ statusCode: 403, statusMessage: 'Only an approved organiser has statements.' })
  const month = String(getQuery(event).month ?? '')
  const range = statementMonth(month)
  if (!range) throw createError({ statusCode: 400, statusMessage: 'Give the month as YYYY-MM' })
  const row = await shareRowOf(mine.id)
  const st = row ? await affiliateStatement(null, row.id, range) : null
  if (!st?.rows.length) throw createError({ statusCode: 404, statusMessage: 'Nothing was earned that month' })
  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'content-disposition', `attachment; filename="Statement ${month}.pdf"`)
  setHeader(event, 'content-type', 'application/pdf')
  return textPdf({ title: `Payout statement, ${month}`, lines: statementLines(st), footer: `${st.partner} - ${month}` })
})
