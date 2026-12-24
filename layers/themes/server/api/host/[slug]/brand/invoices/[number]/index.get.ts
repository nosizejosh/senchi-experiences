import { requireHostAccess } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { textPdf } from '~~/server/utils/simplePdf'
import { corporateFail } from '../../../../../../../../booking/server/utils/corporateRoute'
import { brandInvoiceDocument } from '../../../../../../utils/hostBrand'
import { brandInvoiceParam } from '../../../../../../utils/hostBrandRoute'

/** GET /api/host/:slug/brand/invoices/:number — 82Brands' invoice to this host as PDF; another host's is 404 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const number = brandInvoiceParam(event)
  try {
    const doc = await brandInvoiceDocument(access.org.id, number)
    setHeader(event, 'cache-control', 'private, no-store')
    setHeader(event, 'content-type', 'application/pdf')
    setHeader(event, 'content-disposition', `attachment; filename="Invoice ${doc.number}.pdf"`)
    return textPdf({ title: `Invoice ${doc.number}`, lines: doc.lines, footer: doc.footer })
  }
  catch (err) {
    corporateFail(err)
  }
})
