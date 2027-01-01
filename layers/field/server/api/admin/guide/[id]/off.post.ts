import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { unpublishGuide } from '../../../../utils/guide'

/** POST /api/admin/guide/:id/off — takes a place off the guide at once (#1128). Its words and who is waiting are kept. Sys-admins: nothing more is asked, since taking off harms nobody */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  return await unpublishGuide(me.id, routeId(event))
})
