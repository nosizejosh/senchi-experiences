import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { closeChat } from '../../../../../utils/whatsappChats'

/** POST /api/host/:slug/chats/:id/done — dealt with: off the list, and the concierge answers what comes next (#61, D303). Owners, admins and sys-admins */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  return closeChat(access.org.id, routeId(event), access.user.id)
})
