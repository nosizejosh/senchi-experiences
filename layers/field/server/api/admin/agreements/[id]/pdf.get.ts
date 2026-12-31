import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { pdfOf } from '../../../../utils/agreementOffice'

/** GET /api/admin/agreements/:id/pdf — our copy (#1105, D506). Before both have signed, it says so at the top. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const pdf = await pdfOf(routeId(event))
  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'content-type', 'application/pdf')
  setHeader(event, 'content-disposition', 'attachment; filename="Partner agreement.pdf"')
  return pdf
})
