import { textPdf } from '~~/server/utils/simplePdf'
import { requireSysAdmin } from '../../../../../../../../payments/server/utils/requireSysAdmin'
import { SPONSOR_INVOICE_RE } from '../../../../../../../shared/utils/sponsorInvoice'
import { idIn } from '../../../../../../utils/sponsorAsk'
import { sponsorInvoiceDocument } from '../../../../../../utils/sponsorInvoices'

/** GET /api/admin/hunts/sponsored/:id/invoices/:number — 82Brands' invoice to a hunt's sponsor as a PDF, for a sys-admin (#1338) */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const id = idIn(event)
  const number = String(getRouterParam(event, 'number') ?? '')
  if (!SPONSOR_INVOICE_RE.test(number)) throw createError({ statusCode: 404, statusMessage: 'Invoice not found' })
  const doc = await sponsorInvoiceDocument(id, number)
  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'content-type', 'application/pdf')
  setHeader(event, 'content-disposition', `attachment; filename="Invoice ${doc.number}.pdf"`)
  return textPdf({ title: `Invoice ${doc.number}`, lines: doc.lines, footer: doc.footer })
})
