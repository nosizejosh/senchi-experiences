import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { hostChat } from '../../../../../utils/whatsappChats'

/** GET /api/host/:slug/chats/:id — one chat with who it is and their bookings here (#61, D283). Owners, admins and sys-admins; each read is audited; another host's chat is 404 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const chat = await hostChat(access.org.id, routeId(event), access.user.id)
  if (!chat) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  setHeader(event, 'cache-control', 'private, no-store')
  return chat
})
