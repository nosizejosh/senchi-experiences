import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { geoSite } from '../../../../../../../catalogue/server/utils/geoRecords'
import { INVOICE_RE } from '../../../../../../shared/utils/corporate'
import { sendInvoice } from '../../../../../utils/corporate'
import { corporateFail } from '../../../../../utils/corporateRoute'

const body = z.object({ confirm: z.literal(true) })

/**
 * POST /api/host/:slug/invoices/:number/send — emails the invoice in force to
 * the company's billing email with the PDF attached (#584, D255). A message
 * to a real person (D88): owners and admins, or a sys-admin, with
 * `confirm: true`; through the outbox, so it is held unless messages are
 * live or the address is allowed. Answers { result: sent | held }; 409 for a
 * void invoice, an ended booking, no billing email or a send in the last 10
 * minutes; 502 when the email didn't go. Another host's invoice is 404.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const number = String(getRouterParam(event, 'number') ?? '').toUpperCase()
  if (!INVOICE_RE.test(number)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Confirm that the invoice should be emailed.' })
  try {
    return await sendInvoice(access.org.id, number, geoSite(event).origin, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
