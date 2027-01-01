import { inArray } from 'drizzle-orm'
import { messageLog, whatsappChat } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { forgetWhatsAppConversations } from '../../../concierge/server/utils/conciergeService'
import { forgetComeBacks } from './comeBackSend'
import { forgetIdPairs, sameContact } from './whatsappIds'

/**
 * The chat we hold with a number, for the guest's own copy (#47, D302); null when there is none. Somebody who hid their
 * number has it under Meta's id for them (#1393), and who did so part of the time has two: they read as one, in order
 */
export async function whatsAppHeld(phone: string) {
  const chats = await getAdminDB().select({ messages: whatsappChat.messages, lastWrote: whatsappChat.lastGuestAt }).from(whatsappChat).where(inArray(whatsappChat.contactHash, await sameContact([phone])))
  if (!chats.length) return null
  return {
    lastWrote: new Date(Math.max(...chats.map(c => c.lastWrote.getTime()))),
    messages: chats.flatMap(c => c.messages).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  }
}

/**
 * Forgets numbers on WhatsApp (D125, D134, D302), under every id of Meta's we know them by too (#1393, D545): the chat goes, words and
 * number together, with what the concierge kept of it, the come-back messages they had and what joins the number to Meta's id (#1350), and
 * the message log no longer points at them. A STOP stays, as a keyed hash: forgetting it would start messages again.
 */
export async function forgetWhatsApp(phones: string[], by: string | null) {
  if (!phones.length) return
  const hashes = await sameContact(phones)
  const db = getAdminDB()
  const gone = await db.delete(whatsappChat).where(inArray(whatsappChat.contactHash, hashes)).returning({ id: whatsappChat.id })
  await forgetWhatsAppConversations(hashes)
  await forgetComeBacks(hashes)
  await db.update(messageLog).set({ toHash: null, coverText: null }).where(inArray(messageLog.toHash, hashes))
  // Last: without the pair, a second try after a failure above couldn't find what is under the id
  await forgetIdPairs(hashes)
  if (gone.length) await trace({ action: 'guest.whatsapp_chat_forgotten', userId: by ?? undefined, subject: { type: 'guest', id: 'WhatsApp chat' }, facts: { chats: gone.length, reason: by ? 'request' : 'retention' } })
}
