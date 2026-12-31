import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { openContact } from '../../../../utils/atlas'
import { heardBy } from '../../../../utils/tips'

/** POST /api/admin/atlas/:id/contact — who to ask for. A POST, since each time is written down with who looked (#1109, D455). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const id = routeId(event)
  // Somebody's tip led us to them: what to say first (#1110, D507)
  return { ...await openContact(me.id, id), heard: await heardBy(id) }
})
