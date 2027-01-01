import { and, asc, desc, eq, isNull, lt, or, sql } from 'drizzle-orm'
import { member, messageLog, organization, user as userTable, whatsappChat, whatsappEvent } from '~~/server/database/schema'
import type { ChatReason, WhatsAppChatMessage } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { resendInstance } from '~~/server/utils/drivers'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { hasStopped } from '~~/server/utils/messageLog'
import { contactHash, sendWhatsApp, type WhatsAppResult } from '~~/server/utils/whatsapp'
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { conciergeOn, conciergeWhatsAppIntro, conciergeWhatsAppTurn, deleteOldWhatsAppConversations, dropConversation } from '../../../concierge/server/utils/conciergeService'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { MESSAGE_RULES } from '../../shared/utils/messageRules'
import { CHAT_KEEP_DAYS, CHAT_LINES, canReply, stopWord, wantsPerson } from '../../shared/utils/webhookNotice'
import { brandSignOff } from '../../../themes/shared/utils/siteBrand'

/**
 * Guests' chats with the business number (#61, D238, D302): the concierge
 * answers while its WhatsApp switch is on, and a person when the guest asks
 * for one, after two misses in a row, or when the concierge can't. Logs and
 * audit rows carry the chat's id and what happened, never a word or number.
 */

/** The concierge's own switch on WhatsApp: off, every message goes to a person (D302) */
export const conciergeOnWhatsApp = (env: Record<string, string | undefined> = process.env) => env.NUXT_CONCIERGE_WHATSAPP_ENABLED === 'true'

/** Words kept on one chat: enough to read back, not a history */
const KEEP_MESSAGES = 60
/** A reply this soon after How was it? is about the trip, not a new question */
const REVIEW_REPLY_DAYS = 3

type Chat = typeof whatsappChat.$inferSelect
/** Kept without contact details or codes, whoever wrote it (D239) */
const line = (from: WhatsAppChatMessage['from'], text: string, ref?: string): WhatsAppChatMessage => ({ from, text: scrubContact(text.slice(0, 2000)).text, at: new Date().toISOString(), ...(ref ? { ref } : {}) })

/** The guest's chat, made on their first message; their words are added by the job */
export async function chatFor(contact: string): Promise<string> {
  const now = new Date()
  const [row] = await getAdminDB().insert(whatsappChat).values({ contact, contactHash: contactHash(contact), lastGuestAt: now })
    .onConflictDoUpdate({ target: whatsappChat.contactHash, set: { contact, lastGuestAt: now, updatedAt: now } }).returning({ id: whatsappChat.id })
  return row!.id
}

async function append(chatId: string, added: WhatsAppChatMessage[], set: Partial<typeof whatsappChat.$inferInsert> = {}) {
  await getAdminDB().update(whatsappChat).set({
    ...set,
    messages: sql`(select coalesce(jsonb_agg(m order by n), '[]'::jsonb) from (select m, n from jsonb_array_elements(${whatsappChat.messages} || ${JSON.stringify(added)}::jsonb) with ordinality as x(m, n) order by n desc limit ${KEEP_MESSAGES}) last)`
  }).where(eq(whatsappChat.id, chatId))
}

/** Says something in the chat and keeps it; a refusal is kept out, so the page never shows words that didn't go */
async function say(chat: Chat, from: 'concierge' | 'person' | 'site', text: string, set: Partial<typeof whatsappChat.$inferInsert> = {}, ref?: string): Promise<WhatsAppResult> {
  const r = await sendWhatsApp(chat.contact, { type: 'text', text }, 'Chat reply')
  const went = r.status === 'sent' || r.status === 'unclear' || r.status === 'held'
  if (went) await append(chat.id, [line(from, text, ref)], set)
  else console.error(`[whatsapp] chat ${chat.id}: reply ${r.status}${r.code ? ` (${r.code})` : ''}`)
  return r
}

/** Whose people answer: the host of the guest's latest booking, else the first host */
async function hostFor(contact: string): Promise<string | null> {
  const rows = (await getAdminDB().execute(sql`
    select organization_id as id, 0 as o, created_at from booking where contact_phone = ${contact}
    union all select id, 1 as o, created_at from organization where is_host
    order by o, created_at desc`)).rows as Array<{ id: string, o: number }>
  // Bookings newest first; the hosts then run newest first too, so the first host is the last row
  return rows.find(r => r.o === 0)?.id ?? rows.at(-1)?.id ?? null
}

/** The chat goes to a person: it shows on the host's Today and Inbox, and their owners and admins get one email about it (D129's way) */
async function toPerson(chat: Chat, why: ChatReason, reply: string, ref: string) {
  const db = getAdminDB()
  const organizationId = chat.organizationId ?? await hostFor(chat.contact)
  await db.update(whatsappChat).set({ state: 'person', reason: why, organizationId, waitingSince: new Date(), misses: 0, toldAt: null }).where(eq(whatsappChat.id, chat.id))
  await trace({ action: 'whatsapp.chat_to_person', subject: { type: 'whatsapp_chat', id: chat.id }, facts: { why } })
  await say(chat, 'site', reply, {}, ref)
  await tellHostSafely(chat.id)
}

const WHY_WORDS: Record<ChatReason, string> = {
  asked: 'They asked for a person.',
  not_understood: 'The concierge couldn\'t make out what they need.',
  review: 'They answered How was it?',
  off: 'The concierge doesn\'t answer WhatsApp, so messages come to you.',
  limit: 'The concierge has reached its limit.',
  error: 'The concierge couldn\'t answer.'
}

const tellHostSafely = (id: string) => tellHost(id).catch(err => console.error(`[whatsapp] chat ${id}: host not told: ${String((err as Error)?.message ?? err).split('\n')[0]!.slice(0, 120)}`))

/** A guest who wrote again after the last email, and still waits, once the gap has passed: an email about it, by the minute's run */
export async function tellHostsAgain(now = new Date()) {
  const { chatEmailGapHours } = await rulesNow(MESSAGE_RULES)
  const before = new Date(now.getTime() - chatEmailGapHours * 3_600_000)
  const rows = await getAdminDB().update(whatsappChat).set({ toldAt: null }).where(and(eq(whatsappChat.state, 'person'), sql`${whatsappChat.waitingSince} is not null`, or(
    and(sql`${whatsappChat.lastGuestAt} > ${whatsappChat.toldAt}`, lt(whatsappChat.toldAt, before)),
    // Never told: the job stopped between the handover and its email
    and(isNull(whatsappChat.toldAt), lt(whatsappChat.waitingSince, new Date(now.getTime() - 2 * 60_000)))
  ))).returning({ id: whatsappChat.id })
  for (const r of rows) await tellHostSafely(r.id)
  return rows.length
}

/** One email a handover, claimed before it goes; the chat's address only, nothing the guest said */
async function tellHost(chatId: string) {
  const db = getAdminDB()
  const [c] = await db.update(whatsappChat).set({ toldAt: new Date() }).where(and(eq(whatsappChat.id, chatId), isNull(whatsappChat.toldAt))).returning()
  if (!c?.organizationId) return
  const [org] = await db.select({ slug: organization.slug }).from(organization).where(eq(organization.id, c.organizationId)).limit(1)
  const staff = (await db.select({ email: userTable.email, role: member.role }).from(member).innerJoin(userTable, eq(userTable.id, member.userId)).where(eq(member.organizationId, c.organizationId)))
    .filter(m => m.role === 'owner' || m.role === 'admin').map(m => m.email).filter(Boolean)
  const to = staff.length ? staff : attentionRecipients()
  const s = receiptSettings()
  if (!to.length || s.missing.length) return
  const res = await resendInstance.emails.send({
    from: `${s.brand.name} <${s.from}>`,
    to,
    subject: 'A guest is waiting for you on WhatsApp',
    text: [`A guest's WhatsApp chat is waiting for a person. ${WHY_WORDS[c.reason ?? 'asked']}`, '', `Read it and answer: ${s.base}/admin/${org?.slug}/inbox?chat=${c.id}`, '', 'You can answer for 24 hours after they last wrote.', brandSignOff(s.brand)].join('\n')
  }, { idempotencyKey: `whatsapp-chat-${c.id}-${c.toldAt!.getTime()}` })
  if (res.error) console.error(`[whatsapp] chat ${chatId}: email not sent: ${(res.error as { name?: string }).name ?? 'refused'}`)
}

/** Whether this contact was asked How was it? in the last few days and hasn't written since */
async function answersReview(chat: Chat, contextId: string | null, eventId: string): Promise<boolean> {
  const [r] = await getAdminDB().select({ id: messageLog.providerId, at: messageLog.createdAt }).from(messageLog)
    .where(and(eq(messageLog.toHash, chat.contactHash), eq(messageLog.kind, 'review_request'), eq(messageLog.channel, 'whatsapp'))).orderBy(desc(messageLog.createdAt)).limit(1)
  if (!r || Date.now() - r.at.getTime() > REVIEW_REPLY_DAYS * 86_400_000) return false
  if (contextId && contextId === r.id) return true
  // A voice note isn't their answer yet: they were asked to type it
  return !(chat.messages ?? []).some(m => m.from === 'guest' && !m.text.startsWith('[a voice note') && !m.text.startsWith('[something that') && m.ref !== eventId && new Date(m.at) > r.at)
}

/**
 * One message from a guest, answered (or passed on). `eventId` is on every line it writes, so a job run
 * again after a crash neither repeats their words nor answers twice.
 * `partnerUrl` when the number is a partner's: their typed words go to a person
 */
export async function answerGuest(chatId: string, m: { text: string | null, media: string | null, contextId: string | null }, partnerUrl: string | null, origin: string, eventId: string): Promise<string> {
  const db = getAdminDB()
  const [chat] = await db.select().from(whatsappChat).where(eq(whatsappChat.id, chatId)).limit(1)
  if (!chat) return 'chat gone'
  const rules = await rulesNow(MESSAGE_RULES)
  const voice = m.media === 'audio' || m.media === 'voice'
  const words = m.text ? scrubContact(m.text).text : `[${voice ? 'a voice note' : 'something that isn\'t words'}]`
  const review = chat.state === 'concierge' && !partnerUrl && !!m.text && await answersReview(chat, m.contextId, eventId)
  const seen = (chat.messages ?? []).filter(x => x.ref === eventId)
  if (seen.some(x => x.from !== 'guest')) return 'answered before'
  if (!seen.length) await append(chat.id, [line('guest', words, eventId)])

  // With a person already: the page shows it; nothing answers over them
  if (chat.state === 'person') {
    await db.update(whatsappChat).set({ waitingSince: chat.waitingSince ?? new Date() }).where(eq(whatsappChat.id, chat.id))
    if (!m.text) await say(chat, 'site', voice ? CHAT_LINES.voice : CHAT_LINES.media, {}, eventId)
    return 'with a person'
  }
  if (!m.text) {
    await say(chat, 'site', voice ? CHAT_LINES.voice : CHAT_LINES.media, {}, eventId)
    return voice ? 'voice note' : 'not words'
  }
  if (partnerUrl) {
    await toPerson(chat, 'asked', CHAT_LINES.partner(partnerUrl), eventId)
    return 'partner, to a person'
  }
  if (review) {
    await toPerson(chat, 'review', CHAT_LINES.review, eventId)
    return 'review'
  }
  if (!conciergeOnWhatsApp()) {
    await toPerson(chat, 'off', CHAT_LINES.off, eventId)
    return 'to a person'
  }
  if (wantsPerson(m.text)) {
    await toPerson(chat, 'asked', CHAT_LINES.person, eventId)
    return 'asked for a person'
  }
  // Before anything they write goes to the model for the first time, who answers and how to get a person (D239)
  const introduced = (chat.messages ?? []).some(x => x.from === 'concierge' || x.intro)
  if (!introduced && (await conciergeOn()).on) {
    const hello = await sendWhatsApp(chat.contact, { type: 'text', text: conciergeWhatsAppIntro() }, 'Chat reply')
    if (['sent', 'unclear', 'held'].includes(hello.status)) await append(chat.id, [{ ...line('site', conciergeWhatsAppIntro()), intro: true }])
  }
  const r = await conciergeWhatsAppTurn({ introduced, contactHash: chat.contactHash, conversationId: chat.conversationId, text: words }, origin)
  if ('ended' in r) {
    await toPerson(chat, r.ended, CHAT_LINES.off, eventId)
    return r.ended === 'limit' ? 'limit, to a person' : 'concierge off, to a person'
  }
  const misses = r.missed ? chat.misses + 1 : 0
  const [there] = await db.update(whatsappChat).set({ conversationId: r.conversationId, misses }).where(eq(whatsappChat.id, chat.id)).returning({ id: whatsappChat.id })
  // They were forgotten while it was being answered: what the concierge has just kept of it goes too, and nothing more is said (#1393)
  if (!there) {
    await dropConversation(r.conversationId)
    return 'chat gone'
  }
  if (r.reply) await say(chat, 'concierge', r.link && !r.reply.includes(r.link) ? `${r.reply}\n\n${r.link}` : r.reply, {}, eventId)
  if (r.person || misses >= rules.missesBeforePerson) {
    await toPerson(chat, r.person ? 'asked' : r.reply ? 'not_understood' : 'error', CHAT_LINES.person, eventId)
    return r.person ? 'passed on by the concierge' : 'missed, to a person'
  }
  if (!r.reply) await say(chat, 'site', CHAT_LINES.tryAgain, {}, eventId)
  return r.reply ? 'answered' : 'no answer'
}

/* ---- the host's Inbox ---- */

/** A host's chats that are, or were, with a person: those waiting first. No numbers or words: opening one is what is recorded */
export async function hostChats(organizationId: string, limit = 100) {
  const rows = await getAdminDB().select({ id: whatsappChat.id, state: whatsappChat.state, reason: whatsappChat.reason, waitingSince: whatsappChat.waitingSince, lastGuestAt: whatsappChat.lastGuestAt })
    .from(whatsappChat).where(eq(whatsappChat.organizationId, organizationId))
    .orderBy(sql`(${whatsappChat.state} = 'person' and ${whatsappChat.waitingSince} is not null) desc`, asc(whatsappChat.waitingSince), desc(whatsappChat.lastGuestAt)).limit(limit)
  return rows.map(r => ({ id: r.id, waiting: r.state === 'person' && !!r.waitingSince, withPerson: r.state === 'person', why: r.reason ? WHY_WORDS[r.reason] : null, waitingSince: r.waitingSince?.toISOString() ?? null, lastGuestAt: r.lastGuestAt.toISOString() }))
}

const own = async (organizationId: string, id: string) => (await getAdminDB().select().from(whatsappChat).where(and(eq(whatsappChat.id, id), eq(whatsappChat.organizationId, organizationId))).limit(1))[0] ?? null

/** One chat for the host's owners and admins: the words, who it is and their bookings with this host */
export async function hostChat(organizationId: string, id: string, by: string) {
  const c = await own(organizationId, id)
  if (!c) return null
  const bookings = c.contact.startsWith('+')
    ? (await getAdminDB().execute(sql`select code, status, on_date::text as date from booking where organization_id = ${organizationId}::uuid and contact_phone = ${c.contact} order by on_date desc limit 5`)).rows as Array<{ code: string, status: string, date: string }>
    : []
  await trace({ action: 'whatsapp.chat_read', userId: by, subject: { type: 'whatsapp_chat', id: c.id } })
  return { id: c.id, phone: c.contact.startsWith('+') ? c.contact : null, withPerson: c.state === 'person', waiting: c.state === 'person' && !!c.waitingSince, why: c.reason ? WHY_WORDS[c.reason] : null, messages: c.messages, lastGuestAt: c.lastGuestAt.toISOString(), canReply: canReply(c.lastGuestAt), bookings }
}

/** A person's reply, through the outbox; the chat stays theirs until they hand it back */
export async function replyToChat(organizationId: string, id: string, text: string, by: string) {
  const c = await own(organizationId, id)
  if (!c) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (!canReply(c.lastGuestAt)) throw createError({ statusCode: 409, statusMessage: 'More than 24 hours have passed since they wrote, so WhatsApp won\'t take a reply. Call them, or send a text or email.' })
  // STOP was their last word: nothing more goes until they write again
  if (stopWord(c.messages.filter(m => m.from === 'guest').at(-1)?.text) === 'stop' && await hasStopped(c.contact)) throw createError({ statusCode: 409, statusMessage: 'They replied STOP, so nothing more goes to them on WhatsApp. Call them, or send a text or email.' })
  const r = await say(c, 'person', text, { state: 'person', waitingSince: null })
  const went = r.status === 'sent' || r.status === 'unclear' || r.status === 'held'
  await trace({ action: 'whatsapp.chat_reply', userId: by, subject: { type: 'whatsapp_chat', id: c.id }, outcome: r.status === 'held' ? 'held' : went ? 'success' : 'failure', facts: { result: r.status } })
  if (!went) throw createError({ statusCode: 502, statusMessage: `Not sent: ${r.error ?? r.status}` })
  return { result: r.status }
}

/** Dealt with: the next message is the concierge's again (or comes back here while it is off) */
export async function closeChat(organizationId: string, id: string, by: string) {
  const [c] = await getAdminDB().update(whatsappChat).set({ state: 'concierge', reason: null, waitingSince: null, misses: 0, conversationId: null }).where(and(eq(whatsappChat.id, id), eq(whatsappChat.organizationId, organizationId))).returning({ id: whatsappChat.id })
  if (!c) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await trace({ action: 'whatsapp.chat_done', userId: by, subject: { type: 'whatsapp_chat', id: c.id } })
  return { ok: true }
}

/** STOP or START, kept in the chat so whoever answers sees it */
export const noteStop = (chatId: string, word: 'stop' | 'start', eventId: string) => append(chatId, [line('guest', word.toUpperCase(), eventId)])

/** Chats and notices go 30 days after the last word (D302), and the AI helper's own record of a chat goes with it, or sooner by its setting (#1398, D546) */
export async function deleteOldChats(now = new Date()) {
  const cutoff = new Date(now.getTime() - CHAT_KEEP_DAYS * 86_400_000)
  const events = await getAdminDB().delete(whatsappEvent).where(lt(whatsappEvent.receivedAt, cutoff)).returning({ id: whatsappEvent.id })
  // Before the chats it goes by: stopped between the two, the next run finds both again
  const conversations = await deleteOldWhatsAppConversations(cutoff)
  const chats = await getAdminDB().delete(whatsappChat).where(lt(whatsappChat.lastGuestAt, cutoff)).returning({ id: whatsappChat.id })
  return { chats: chats.length, conversations, events: events.length }
}
