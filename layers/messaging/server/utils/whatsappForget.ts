import { eq, inArray } from 'drizzle-orm'
import { messageLog, whatsappChat } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { forgetWhatsAppConversations } from '../../../concierge/server/utils/conciergeService'
import { contactHash } from '~~/server/utils/whatsapp'

/** The chat we hold under a number, for the guest's own copy (#47, D283); null when there is none */
export async function whatsAppHeld(phone: string) {
  const [c] = await getAdminDB().select({ messages: whatsappChat.messages, lastWrote: whatsappChat.lastGuestAt }).from(whatsappChat).where(eq(whatsappChat.contactHash, contactHash(phone))).limit(1)
  return c ? { lastWrote: c.lastWrote, messages: c.messages } : null
}

/**
 * Forgets numbers on WhatsApp (D125, D134, D283): the chat goes, words and
 * number together, with what the concierge kept of it, and the message log no longer points at them. A STOP
 * stays, as a keyed hash: forgetting it would start messages again.
 */
export async function forgetWhatsApp(phones: string[], by: string | null) {
  const hashes = [...new Set(phones)].map(p => contactHash(p))
  if (!hashes.length) return
  const db = getAdminDB()
  const gone = await db.delete(whatsappChat).where(inArray(whatsappChat.contactHash, hashes)).returning({ id: whatsappChat.id })
  await forgetWhatsAppConversations(hashes)
  await db.update(messageLog).set({ toHash: null, coverText: null }).where(inArray(messageLog.toHash, hashes))
  if (gone.length) await logAuditEvent({ userId: by ?? undefined, category: 'guest_data', action: 'guest.whatsapp_chat_forgotten', targetType: 'guest', targetId: 'WhatsApp chat', details: JSON.stringify({ chats: gone.length, reason: by ? 'request' : 'retention' }) })
}
