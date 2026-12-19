import { z } from 'zod'
import { textPdf } from '~~/server/utils/simplePdf'
import { UUID } from '../../../../../catalogue/server/utils/hostCatalogue'
import { statementMonth, statementCsv, statementLines } from '../../../../shared/utils/payouts'
import { affiliateStatement, partnerStatement, PayoutError } from '../../../utils/payoutList'
import { ownAffiliate, requirePartnerAccess } from '../../../utils/partnerPortal'

const query = z.object({ host: z.string().regex(UUID), affiliate: z.string().regex(UUID).optional(), month: z.string().regex(/^\d{4}-\d{2}$/), format: z.enum(['csv', 'pdf']).default('pdf') })

/**
 * GET /api/partner/:slug/statement?host=&month=YYYY-MM&format=csv|pdf — the
 * partner's own monthly statement from one host (#64, D169): the same file the
 * host sends (D124). 404 for a host they don't supply. With `affiliate=` (its
 * id), the statement of the affiliate that is this organisation (#610, D228):
 * 404 for any other affiliate.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event)
  const q = query.safeParse(getQuery(event))
  const range = q.success ? statementMonth(q.data.month) : null
  if (!q.success || !range) throw createError({ statusCode: 400, statusMessage: 'Give host (its id), month as YYYY-MM and format csv or pdf' })
  try {
    if (q.data.affiliate && !(await ownAffiliate(access.org.id, q.data.affiliate))) throw new PayoutError(404, 'No affiliate earnings at this host')
    const st = q.data.affiliate ? await affiliateStatement(q.data.host, q.data.affiliate, range) : await partnerStatement(q.data.host, access.org.id, range)
    // An affiliate statement says so in its name, so it never overwrites the partner statement for the same host and month
    const name = `${q.data.affiliate ? 'Affiliate statement' : 'Statement'} ${st.host.replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'host'} ${q.data.month}.${q.data.format}`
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
