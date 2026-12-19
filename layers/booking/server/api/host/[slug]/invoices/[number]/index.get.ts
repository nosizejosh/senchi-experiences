import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { geoSite } from '../../../../../../../catalogue/server/utils/geoRecords'
import { textPdf } from '~~/server/utils/simplePdf'
import { INVOICE_RE } from '../../../../../../shared/utils/corporate'
import { invoiceDocument } from '../../../../../utils/corporate'
import { corporateFail } from '../../../../../utils/corporateRoute'

/**
 * GET /api/host/:slug/invoices/:number — an invoice as PDF (#63, D224): the
 * host's members, or a sys-admin. A void one still downloads, marked void.
 * For owners and admins it carries the booking's pay link while money is
 * left to pay (the guest's own link, as on the booking page). Another
 * host's invoice is 404.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const number = String(getRouterParam(event, 'number') ?? '').toUpperCase()
  if (!INVOICE_RE.test(number)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  try {
    const doc = await invoiceDocument({ orgId: access.org.id, number }, access.canEdit ? geoSite(event).origin : null)
    setHeader(event, 'cache-control', 'private, no-store')
    setHeader(event, 'content-type', 'application/pdf')
    setHeader(event, 'content-disposition', `attachment; filename="Invoice ${doc.number}.pdf"`)
    return textPdf({ title: `Invoice ${doc.number}${doc.status === 'void' ? ' (void)' : ''}`, lines: doc.lines, footer: doc.footer })
  }
  catch (err) {
    corporateFail(err)
  }
})
