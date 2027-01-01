import { eq, inArray, sql } from 'drizzle-orm'
import { partnerProfile, whatsappEvent, whatsappStop } from '~~/server/database/schema'
import type { WhatsAppEventData } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { settleCode } from '~~/server/utils/codeCover'
import { applyStatus } from '~~/server/utils/messageLog'
import { contactHash, sendWhatsApp } from '~~/server/utils/whatsapp'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { CHAT_LINES, stopWord, type Notice } from '../../shared/utils/webhookNotice'
import { dutyPersonAt, takeByTap } from '../../../tripdays/server/utils/dutyCalls'
import { readDutyTap } from '../../../tripdays/shared/utils/dutyOrder'
import { answerTip, takeTip } from '../../../field/server/utils/tipInbound'
import { noteComeBackReply } from './comeBackSend'
import { answerPartnerTap, partnerPage } from './partnerReplies'
import { sameContact } from './whatsappIds'
import { answerGuest, chatFor, noteStop } from './whatsappChats'

/** Delivery notices and partners' taps; guests' words apart, so a slow answer never holds up a Yes */
export const WHATSAPP_EVENT_QUEUE = 'whatsapp.event'
export const WHATSAPP_CHAT_QUEUE = 'whatsapp.chat'
export const WHATSAPP_SWEEP_QUEUE = 'whatsapp.sweep'
const MAX_ATTEMPTS = 5

/**
 * Stores each notice once, by Meta's own id, and queues it. What is kept has
 * no number in it: a guest's goes on their chat, a partner's tap keeps which
 * partners the number belongs to, and words are scrubbed first (D239).
 */
export async function storeNotices(notices: Notice[]): Promise<number> {
  const db = getAdminDB()
  let stored = 0
  for (const n of notices) {
    const [had] = await db.select({ id: whatsappEvent.id }).from(whatsappEvent).where(eq(whatsappEvent.eventKey, n.key)).limit(1)
    if (had) continue
    let data: WhatsAppEventData
    if (n.kind === 'status') data = { type: 'status', id: n.id, ref: n.ref, status: n.status, code: n.code, title: n.title, at: n.at }
    else {
      // I've got it, from someone on the duty roster (#1112): the button and the number together, so a stranger who sends the words has nothing
      const call = readDutyTap(n.payload)
      const onDuty = call ? await dutyPersonAt(n.from) : null
      const partners = n.from.startsWith('+') ? (await db.select({ id: partnerProfile.organizationId }).from(partnerProfile).where(eq(partnerProfile.whatsappContact, n.from))).map(p => p.id) : []
      const stop = stopWord(n.text)
      const them: [string, ...string[]] = [n.from, ...(n.userId ? [n.userId] : [])]
      if (stop) await setStop(them, stop)
      // About a tip (#1110), from anyone, a partner too. While tips are off this is null, and everything below is as it was
      const about = call || stop ? null : await takeTip(n)
      // Anything somebody writes but START ends the come-back rule it answers, a partner's own words too (#1099). A tap answers an ask, never that
      if (stop !== 'start' && !n.payload) await noteComeBackReply(await sameContact(them), n.contextId, stop === 'stop')
      // A partner's tap, or a message WhatsApp Web sent without its button: the stops are theirs, not a guest's chat
      if (call && onDuty) data = { type: 'duty', personId: onDuty, callId: call }
      else if (about) data = { ...about, chatId: await chatFor(n.from) }
      else if (partners.length && (n.payload || stop || n.media === 'unsupported')) data = { type: 'partner', partnerIds: partners, payload: n.payload, contextId: n.contextId, stop }
      else data = { type: 'guest', chatId: await chatFor(n.from), text: n.text ? scrubContact(n.text.slice(0, 2000)).text : null, media: n.media, contextId: n.contextId, partnerIds: partners, stop }
    }
    const [row] = await db.insert(whatsappEvent).values({ eventKey: n.key, data }).onConflictDoNothing({ target: whatsappEvent.eventKey }).returning({ id: whatsappEvent.id })
    if (!row) continue
    stored++
    await queue(row.id, data.type)
  }
  return stored
}

async function queue(id: string, type: WhatsAppEventData['type']) {
  try {
    await (await usePgBoss()).send(type === 'guest' ? WHATSAPP_CHAT_QUEUE : WHATSAPP_EVENT_QUEUE, { id }, { singletonKey: id })
  }
  catch {
    // The minute's sweep queues it
  }
}

/**
 * STOP and START take effect as they arrive: nothing sent after a STOP waits for a job. They count for every way we know the person,
 * their number and Meta's id for them (#1350), so a STOP from somebody who hides their number stops what we send to it
 */
async function setStop(from: [string, ...string[]], word: 'stop' | 'start') {
  const db = getAdminDB()
  const hashes = await sameContact(from)
  if (word === 'stop') await db.insert(whatsappStop).values(hashes.map(contactHash => ({ contactHash }))).onConflictDoNothing()
  else await db.delete(whatsappStop).where(inArray(whatsappStop.contactHash, hashes))
  await trace({ action: `whatsapp.${word}`, subject: { type: 'contact', id: contactHash(from[0]).slice(0, 12) } })
}

/** Runs one notice. Never throws: a failure is counted and the sweep brings it back, five times at most */
export async function processEvent(id: string): Promise<string> {
  const db = getAdminDB()
  const [e] = await db.update(whatsappEvent).set({ attempts: sql`${whatsappEvent.attempts} + 1` }).where(sql`${whatsappEvent.id} = ${id}::uuid and ${whatsappEvent.state} = 'received'`).returning()
  if (!e?.data) return 'already done'
  try {
    const note = await run(e.data, e.id)
    // The words have been used: only the note stays
    await db.update(whatsappEvent).set({ state: 'processed', data: null, note: note.slice(0, 200), processedAt: new Date() }).where(eq(whatsappEvent.id, id))
    return note
  }
  catch (err) {
    // The database's own words, never the query with its values
    const why = String((err as { cause?: Error })?.cause?.message ?? (err as Error)?.message ?? err).split('\n')[0]!.slice(0, 160)
    const last = e.attempts >= MAX_ATTEMPTS
    await db.update(whatsappEvent).set({ note: why, ...(last ? { state: 'failed', data: null, processedAt: new Date() } : {}) }).where(eq(whatsappEvent.id, id))
    console.error(`[whatsapp] notice ${id} ${last ? 'gave up' : 'failed, trying again'}: ${why}`)
    return last ? 'gave up' : 'failed'
  }
}

async function run(d: WhatsAppEventData, eventId: string): Promise<string> {
  // A shared plan's code is in no ledger (#715): the server that sent it texts it when it wasn't delivered
  if (d.type === 'status') return await settleCode(d.id, d.status) ? `code: ${d.status}` : applyStatus(d)
  if (d.type === 'duty') {
    const r = await takeByTap(d.personId, d.callId)
    if (r) await sendWhatsApp(r.phone, { type: 'text', text: r.text }, 'Duty reply')
    return r ? 'duty tap answered' : 'not on duty any more'
  }
  if (d.type === 'tip') return answerTip(d)
  if (d.type === 'partner') {
    if (!d.stop) return answerPartnerTap(d.partnerIds, d.payload)
    const [p] = await getAdminDB().select({ phone: partnerProfile.whatsappContact }).from(partnerProfile).where(inArray(partnerProfile.organizationId, d.partnerIds)).limit(1)
    if (p?.phone) await sendWhatsApp(p.phone, { type: 'text', text: d.stop === 'stop' ? CHAT_LINES.stopped : CHAT_LINES.started }, 'Partner reply')
    return `partner ${d.stop}`
  }
  if (d.stop) {
    await noteStop(d.chatId, d.stop, eventId)
    const [c] = (await getAdminDB().execute(sql`select contact from whatsapp_chat where id = ${d.chatId}::uuid`)).rows as Array<{ contact: string }>
    if (c) await sendWhatsApp(c.contact, { type: 'text', text: d.stop === 'stop' ? CHAT_LINES.stopped : CHAT_LINES.started }, 'Chat reply')
    return d.stop
  }
  return answerGuest(d.chatId, d, d.partnerIds.length ? await partnerPage(d.partnerIds) : null, receiptSettings().base, eventId)
}

/** Notices that never reached a queue, or failed: queued again, oldest first */
export async function requeueEvents(): Promise<number> {
  const rows = (await getAdminDB().execute(sql`select id, data->>'type' as type from whatsapp_event where state = 'received' and received_at < now() - interval '1 minute' order by received_at limit 100`)).rows as Array<{ id: string, type: WhatsAppEventData['type'] }>
  for (const r of rows) await queue(r.id, r.type)
  return rows.length
}
