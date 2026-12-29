import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { openContact } from '../../../../utils/atlas'

/** POST /api/admin/atlas/:id/contact — who to ask for. A POST, since each time is written down with who looked (#1109, D455). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await openContact(me.id, routeId(event))
})
