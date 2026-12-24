import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { replyToChat } from '../../../../../utils/whatsappChats'

const body = z.object({ text: z.string().trim().min(1).max(2000) })

/** POST /api/host/:slug/chats/:id/reply — a person's answer on WhatsApp, through the outbox (D88), within 24 hours of the guest's last words (#61, D302). Owners, admins and sys-admins */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Write a reply of up to 2,000 characters.' })
  return replyToChat(access.org.id, id, b.data.text, access.user.id)
})
