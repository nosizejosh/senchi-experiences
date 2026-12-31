import { z } from '../../../../../../shared/app/utils/zod'
import { textPdf } from '~~/server/utils/simplePdf'
import { UUID } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requirePayoutAccess } from '../../../../utils/payoutAccess'
import { statementMonth, statementCsv, statementLines } from '../../../../../shared/utils/payouts'
import { affiliateStatement, partnerStatement, PayoutError } from '../../../../utils/payoutList'

const query = z.object({ partner: z.string().regex(UUID).optional(), affiliate: z.string().regex(UUID).optional(), month: z.string().regex(/^\d{4}-\d{2}$/), format: z.enum(['csv', 'pdf']).default('csv') })

/**
 * GET /api/host/:slug/payouts/statement?partner=|affiliate=&month=YYYY-MM&format=csv|pdf
 * — a partner's monthly statement (#46, PRD Payouts) to send them: each stop
 * on a payout that month, what it owed and when it was paid; or an
 * affiliate's (#533, D228): each earning on this host's bookings that month,
 * its payout and when it was paid; a scout's too, by the same id, for
 * sys-admins (#1107). Booking codes only, no guest details.
 * The host's members, or a sys-admin.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePayoutAccess(event)
  const q = query.safeParse(getQuery(event))
  const range = q.success ? statementMonth(q.data.month) : null
  if (!q.success || !range || !q.data.partner === !q.data.affiliate) throw createError({ statusCode: 400, statusMessage: 'Give partner or affiliate (its id), month as YYYY-MM and format csv or pdf' })
  try {
    const st = q.data.affiliate ? await affiliateStatement(access.org.id, q.data.affiliate, range, access) : await partnerStatement(access.org.id, q.data.partner!, range)
    const name = `Statement ${st.partner.replace(/[^A-Za-z0-9 _-]/g, '').trim() || (q.data.affiliate ? 'affiliate' : 'partner')} ${q.data.month}.${q.data.format}`
    setHeader(event, 'cache-control', 'private, no-store')
    setHeader(event, 'content-disposition', `attachment; filename="${name}"`)
    if (q.data.format === 'csv') {
      setHeader(event, 'content-type', 'text/csv; charset=utf-8')
      return statementCsv(st)
    }
    setHeader(event, 'content-type', 'application/pdf')
    return textPdf({ title: `Payout statement, ${q.data.month}`, lines: statementLines(st), footer: `${st.partner} - ${q.data.month}` })
  }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
