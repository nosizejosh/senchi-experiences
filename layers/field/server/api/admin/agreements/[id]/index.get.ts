import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { agreementPage } from '../../../../utils/agreementOffice'

/** GET /api/admin/agreements/:id — one agreement in full: its words, who signed, and what to look at before signing for us (#1105, D506). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await agreementPage(routeId(event), me.id)
})
