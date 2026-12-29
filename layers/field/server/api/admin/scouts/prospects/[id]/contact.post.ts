import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { prospectContact } from '../../../../../utils/scoutOffice'

/** POST /api/admin/scouts/prospects/:id/contact — who to ask for at a prospect. A POST, since each time is written down with who looked (#1109, D455). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await prospectContact(me.id, routeId(event))
})
