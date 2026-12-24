import { and, eq, sql } from 'drizzle-orm'
import { messageLog, whatsappStop } from '../database/schema'
import type { MessageStatus } from '../database/schema'
import { getAdminDB } from './db-admin'
import { logAuditEvent } from './auditLogger'
import { safeSubject } from './outbox'
import { gsmText, sendSms } from './sms'
import { contactHash, sendWhatsApp, whatsappAddress, whatsappOn, type WhatsAppTemplate } from './whatsapp'

/**
 * WhatsApp's own ledger (#43, D300): each message is claimed in
 * `message_log` before it is sent, so it goes once however often a job
 * runs. When Meta refuses it, or says later that it wasn't delivered, a text
 * covers it, once. docs/code/58-whatsapp.md
 */
export interface LogTarget {
  bookingId: string
  code: string
  audience: 'guest' | 'partner'
  kind: string
  /** Unique for the kind: what the message is about */
  subject: string
  lineId?: string | null
}

export type WhatsAppOutcome = 'sent' | 'unclear' | 'held' | 'sending' | 'no_address' | 'not_configured' | 'failed' | 'skipped'

/** Left `sending` this long, a send crashed; an unclear one with no word from Meta gets its text */
const STUCK_MS = 10 * 60_000

/** Replied STOP: nothing by WhatsApp (D300); a text or email still carries what they need */
export async function hasStopped (phone: string): Promise<boolean> {
  const [r] = await getAdminDB().select({ h: whatsappStop.contactHash }).from(whatsappStop).where(eq(whatsappStop.contactHash, contactHash(phone))).limit(1)
  return !!r
}

/** Takes a channel for one message: a new row, or one left sending by a crash, or refused for now and not covered by a text */
export async function claimLog (t: LogTarget, channel: 'whatsapp' | 'sms' | 'email', extra: { template?: string, toHash?: string, coverText?: string | null } = {}): Promise<{ claimed: string } | { claimed: null, status: MessageStatus, retry: boolean, covered: boolean }> {
  const db = getAdminDB()
  const id = (await db.execute(sql`
    insert into message_log (id, organization_id, booking_id, line_id, audience, kind, subject, channel, template, to_hash, cover_text)
    select gen_random_uuid(), b.organization_id, b.id, ${t.lineId ?? null}::uuid, ${t.audience}, ${t.kind}, ${t.subject}, ${channel}, ${extra.template ?? null}, ${extra.toHash ?? null}, ${extra.coverText ?? null}
    from booking b where b.id = ${t.bookingId}::uuid
    on conflict (kind, subject, channel) do nothing returning id`)).rows[0]?.id as string | undefined
  if (id) return { claimed: id }
  // Email and SMS rows are taken again as the receipts' are (D148); WhatsApp's only while nothing covered it
  const again = (await db.execute(sql`
    update message_log set status = 'sending', error = null, error_code = null, retry = false, cover_text = ${extra.coverText ?? null}, updated_at = now()
    where kind = ${t.kind} and subject = ${t.subject} and channel = ${channel} and cover is null
      and ((status = 'failed' and (channel <> 'whatsapp' or retry)) or (status = 'not_configured')
        or (status = 'sending' and updated_at < now() - make_interval(secs => ${STUCK_MS / 1000})))
    returning id`)).rows[0]?.id as string | undefined
  if (again) return { claimed: again }
  const [row] = await db.select({ status: messageLog.status, retry: messageLog.retry, cover: messageLog.cover }).from(messageLog)
    .where(and(eq(messageLog.kind, t.kind), eq(messageLog.subject, t.subject), eq(messageLog.channel, channel))).limit(1)
  return { claimed: null, status: row?.status ?? 'sending', retry: row?.retry ?? false, covered: ['sent', 'unclear', 'held'].includes(row?.cover ?? '') }
}

/** How a row's status counts for the dispatcher */
const outcomeOf = (s: MessageStatus): WhatsAppOutcome => s === 'delivered' || s === 'read' ? 'sent' : s

export async function auditMessage (t: LogTarget, channel: string, outcome: string, error?: string | null) {
  await logAuditEvent({
    category: 'messages',
    action: t.kind,
    targetType: 'booking',
    targetId: t.bookingId,
    status: outcome === 'sent' || outcome === 'unclear' ? 'success' : outcome === 'held' ? 'held' : outcome === 'sending' ? 'pending' : 'failure',
    details: JSON.stringify({ code: t.code, channel, outcome, ...(t.audience === 'partner' ? { to: 'partner' } : {}), ...(error ? { error: safeSubject(error) } : {}) })
  })
}

/**
 * One message by WhatsApp: off, no template or a STOP is `skipped`, so the
 * caller goes on to SMS as before; otherwise claimed, sent and recorded.
 * `coverText` is kept until Meta says whether it was delivered.
 */
export async function sendTemplate (t: LogTarget, phone: string, template: WhatsAppTemplate | null, coverText: string | null): Promise<{ outcome: WhatsAppOutcome, retry: boolean, error?: string }> {
  if (!template || !whatsappOn() || !whatsappAddress(phone)) return { outcome: 'skipped', retry: false }
  if (await hasStopped(phone)) return { outcome: 'skipped', retry: false }
  const claim = await claimLog(t, 'whatsapp', { template: template.name, toHash: contactHash(phone), coverText })
  // Already covered by a text (at once, or when Meta said it wasn't delivered): they have it, so a job run again adds nothing
  if (claim.claimed === null) return claim.covered ? { outcome: 'sent', retry: false } : { outcome: outcomeOf(claim.status), retry: claim.retry }
  const r = await sendWhatsApp(phone, template, `${t.kind} for ${t.code}`, { ref: claim.claimed })
  const went = r.status === 'sent' || r.status === 'unclear'
  // A notice can arrive before this line runs: its word (delivered, failed) is never put back to sent
  await getAdminDB().execute(sql`
    update message_log set
      status = case when status = 'sending' then ${r.status} else status end,
      provider_id = coalesce(${r.id ?? null}, provider_id), error = ${r.error ?? null}, error_code = coalesce(${r.code ?? null}::int, error_code),
      retry = ${!!r.retry}, cover_text = ${went ? sql`cover_text` : sql`null`}, sent_at = ${went ? sql`now()` : sql`null`}, updated_at = now()
    where id = ${claim.claimed}::uuid`)
  await auditMessage(t, 'whatsapp', r.status, r.error)
  return { outcome: r.status, retry: !!r.retry, error: r.error }
}

/** A text is about to go in place of a refused WhatsApp message: from here WhatsApp isn't tried again for it */
export async function markCovered (t: LogTarget, cover: string | null) {
  await getAdminDB().update(messageLog).set({ cover, ...(cover && cover !== 'sending' ? { coverText: null } : {}) }).where(and(eq(messageLog.kind, t.kind), eq(messageLog.subject, t.subject), eq(messageLog.channel, 'whatsapp')))
}

/** Where a message that wasn't delivered goes now: the guest's number on the booking or their own share, or the partner's business number */
async function numberFor (row: { bookingId: string, lineId: string | null, audience: string, toHash: string | null }): Promise<string | null> {
  const db = getAdminDB()
  const found = row.audience === 'partner'
    ? (await db.execute(sql`select p.whatsapp_contact as phone from booking_line l join partner_profile p on p.organization_id = l.supplier_organization_id where l.id = ${row.lineId}::uuid`)).rows
    : (await db.execute(sql`select contact_phone as phone from booking where id = ${row.bookingId}::uuid union select phone from booking_payer where booking_id = ${row.bookingId}::uuid`)).rows
  // Only the number it was sent to: a contact changed or forgotten since gets nothing
  return (found as Array<{ phone: string | null }>).map(r => r.phone).find(p => p && contactHash(p) === row.toHash) ?? null
}

/**
 * The text for a WhatsApp message that didn't get there, once: `cover` is
 * claimed in one statement before the text goes. A text the provider clearly
 * refused keeps its words, and the sweep tries again; anything else settles it.
 */
export async function coverBySms (logId: string): Promise<string> {
  const db = getAdminDB()
  const row = (await db.execute(sql`
    update message_log m set cover = 'sending', updated_at = now()
    where m.id = ${logId}::uuid and m.cover_text is not null and (m.cover is null or m.cover = 'failed')
    returning m.booking_id, m.line_id, m.audience, m.to_hash, m.kind, m.subject, m.cover_text as text,
      (select code from booking b where b.id = m.booking_id) as code`)).rows[0] as { booking_id: string, line_id: string | null, audience: 'guest' | 'partner', to_hash: string | null, kind: string, subject: string, text: string, code: string } | undefined
  if (!row) return 'nothing to cover'
  let phone: string | null
  try {
    phone = await numberFor({ bookingId: row.booking_id, lineId: row.line_id, audience: row.audience, toHash: row.to_hash })
  }
  catch (err) {
    // Nothing has gone: the sweep takes it again
    await db.update(messageLog).set({ cover: 'failed' }).where(eq(messageLog.id, logId))
    throw err
  }
  const r = phone ? await sendSms(phone, gsmText(row.text), `${row.kind} for ${row.code}`) : { status: 'no_address' as const, error: 'The number changed or was removed' }
  await db.update(messageLog).set({ cover: r.status, ...(r.status === 'failed' ? {} : { coverText: null }) }).where(eq(messageLog.id, logId))
  await auditMessage({ bookingId: row.booking_id, code: row.code, audience: row.audience, kind: row.kind, subject: row.subject }, 'sms', r.status, r.error)
  return `${row.kind} for ${row.code}: covered by SMS, ${r.status}`
}

/**
 * Meta's word on one message: sent, delivered or read only ever move it
 * forward; failed counts unless it was already delivered, and brings the
 * text. Matched by Meta's id, or by our own id when the send had no answer.
 */
export async function applyStatus (e: { id: string, ref: string | null, status: string, code: number | null, title: string | null, at: string | null }): Promise<string> {
  const db = getAdminDB()
  const ref = e.ref && /^[0-9a-f-]{36}$/.test(e.ref) ? e.ref : null
  const [row] = await db.select().from(messageLog).where(ref ? eq(messageLog.id, ref) : eq(messageLog.providerId, e.id)).limit(1)
  if (!row || row.channel !== 'whatsapp') return 'not a logged message'
  const at = e.at ? new Date(e.at) : new Date()
  if (e.status === 'failed') {
    if (row.status === 'delivered' || row.status === 'read') return 'already delivered'
    await db.update(messageLog).set({ status: 'failed', retry: false, providerId: e.id, errorCode: e.code, error: safeSubject(e.title ?? 'Not delivered') }).where(eq(messageLog.id, row.id))
    const [b] = (await db.execute(sql`select code from booking where id = ${row.bookingId}::uuid`)).rows as Array<{ code: string }>
    await auditMessage({ bookingId: row.bookingId, code: b?.code ?? '', audience: row.audience, kind: row.kind, subject: row.subject }, 'whatsapp', 'failed', `Not delivered (${e.code ?? 'no code'})`)
    return coverBySms(row.id)
  }
  const rank: Record<string, number> = { sending: 0, unclear: 0, failed: 1, sent: 1, delivered: 2, read: 3 }
  if (!(e.status in rank) || e.status === 'failed' || rank[e.status]! <= (rank[row.status] ?? 9)) {
    if (!row.providerId) await db.update(messageLog).set({ providerId: e.id }).where(eq(messageLog.id, row.id))
    return `already ${row.status}`
  }
  const there = e.status === 'delivered' || e.status === 'read'
  await db.update(messageLog).set({
    status: e.status as MessageStatus, providerId: e.id, error: null, errorCode: null,
    ...(there ? { deliveredAt: row.deliveredAt ?? at, coverText: null } : {}),
    ...(e.status === 'read' ? { readAt: at } : {})
  }).where(eq(messageLog.id, row.id))
  return `${row.kind}: ${e.status}`
}

/** Worth a text soon when it hasn't arrived: an ask's clock is running, or it is about today */
export const URGENT_KINDS = ['partner_ask', 'trip_today', 'weather_alert', 'weather_move_answer', 'weather_change'] as const

export interface CoverTimes {
  /** Minutes an urgent message may wait to be delivered before its text goes */
  urgentMinutes: number
  /** Hours any other may */
  laterHours: number
  /** Inside the day's hours: the ones that aren't urgent wait for them */
  daytime: boolean
}

/**
 * Texts for messages that haven't arrived: no clear answer and no word from
 * Meta; accepted but never delivered (a phone with no data: Meta keeps
 * trying and tells us nothing); and a text the provider refused, tried again
 * less and less often. An ask already answered or out of time gets none.
 * Words kept for cover go after two days.
 */
export async function sweepCovers (t: CoverTimes): Promise<string[]> {
  const db = getAdminDB()
  const urgent = sql`m.kind in (${sql.join(URGENT_KINDS.map(k => sql`${k}`), sql`, `)})`
  const rows = (await db.execute(sql`
    select m.id from message_log m where m.channel = 'whatsapp' and m.cover_text is not null and (
      (m.cover is null and m.status = 'unclear' and m.updated_at < now() - make_interval(secs => ${STUCK_MS / 1000}))
      or (m.cover is null and m.status = 'sent' and ${urgent} and m.sent_at < now() - make_interval(mins => ${t.urgentMinutes}))
      or (m.cover is null and m.status = 'sent' and ${t.daytime} and m.sent_at < now() - make_interval(hours => ${t.laterHours}))
      or (m.cover = 'failed' and m.updated_at < now() - greatest(interval '5 minutes', (now() - m.created_at) / 4)))
      and (m.kind <> 'partner_ask' or exists (select 1 from booking_line l where l.id = m.line_id and l.status = 'requested' and (l.partner_due_at is null or l.partner_due_at > now())))
    limit 50`)).rows as Array<{ id: string }>
  const out: string[] = []
  for (const r of rows) out.push(await coverBySms(r.id))
  await db.execute(sql`update message_log set cover_text = null where cover_text is not null and created_at < now() - interval '2 days'`)
  return out
}
