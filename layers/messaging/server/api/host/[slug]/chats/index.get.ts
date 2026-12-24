import { whatsappOn } from '~~/server/utils/whatsapp'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { hostChats } from '../../../../utils/whatsappChats'

/** GET /api/host/:slug/chats — the host's WhatsApp chats, those waiting for a person first (#61, D283). Owners, admins and sys-admins; no numbers here */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  setHeader(event, 'cache-control', 'private, no-store')
  return { on: whatsappOn(), chats: await hostChats(access.org.id) }
})
