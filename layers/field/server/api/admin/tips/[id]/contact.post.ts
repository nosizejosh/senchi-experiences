import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { tipContact } from '../../../../utils/tips'

/** POST /api/admin/tips/:id/contact — the business's phone. A POST, since each time is written down with who looked (D455). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await tipContact(me.id, routeId(event))
})
