import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { atlasPage } from '../../../../utils/atlas'

/** GET /api/admin/atlas/:id — one entry and everything known of it but its contact, which contact.post.ts gives (#1109, D455). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await atlasPage(routeId(event))
})
