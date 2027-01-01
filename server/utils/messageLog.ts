import { and, eq, sql } from 'drizzle-orm'
import { messageLog, whatsappStop } from '../database/schema'
import type { MessageStatus } from '../database/schema'
import { getAdminDB } from './db-admin'
import { trace } from '../../layers/activity/server/utils/trace'
import { safeSubject } from './outbox'
import { gsmText, sendSms } from './sms'
import { attentionPhones } from './attentionPhones'
import { contactHash, sendWhatsApp, whatsappAddress, whatsappOn, type WhatsAppTemplate } from './whatsapp'

/**
 * WhatsApp's own ledger (#43, D299): each message is claimed in
 * `message_log` before it is sent, so it goes once however often a job
 * runs. When Meta refuses it, or says later that it wasn't delivered, a text
 * covers it, once. docs/code/58-whatsapp.md
 */
export interface LogTarget {
  /** Null, with `audience` null and an empty `code`, for a message about no booking (#715) */
  bookingId: string | null
  code: string
  /** `staff`: the host's owners and admins, by email (#949, D398) */
  audience: 'guest' | 'partner' | 'staff' | null
  kind: string
  /** Unique for the kind: what the message is about */
  subject: string
  lineId?: string | null
}

export type WhatsAppOutcome = 'sent' | 'unclear' | 'held' | 'sending' | 'no_address' | 'not_configured' | 'failed' | 'skipped'

/** Meta's code for someone who turned off our marketing in WhatsApp itself: as a STOP, so nothing goes in its place (#715) */
const OPTED_OUT = 131050

/** Left `sending` this long, a send crashed; an unclear one with no word from Meta gets its text */
const STUCK_MS = 10 * 60_000

/** Replied STOP: nothing by WhatsApp (D299); a text or email still carries what they need */
export async function hasStopped (phone: string): Promise<boolean> {
  const [r] = await getAdminDB().select({ h: whatsappStop.contactHash }).from(whatsappStop).where(eq(whatsappStop.contactHash, contactHash(phone))).limit(1)
  return !!r
}

/** Takes a channel for one message: a new row, or one left sending by a crash, or refused for now and not covered by a text */
export async function claimLog (t: LogTarget, channel: 'whatsapp' | 'sms' | 'email', extra: { template?: string, toHash?: string, coverText?: string | null } = {}): Promise<{ claimed: string } | { claimed: null, status: MessageStatus, retry: boolean, covered: boolean }> {
  const db = getAdminDB()
  const id = (await db.execute(sql`
    insert into message_log (id, organization_id, booking_id, line_id, audience, kind, subject, channel, template, to_hash, cover_text)
    select gen_random_uuid(), coalesce(b.organization_id, p.id), b.id, ${t.lineId ?? null}::uuid, ${t.audience}, ${t.kind}, ${t.subject}, ${channel}, ${extra.template ?? null}, ${extra.toHash ?? null}, ${extra.coverText ?? null}
    from (select id from organization where is_platform order by created_at limit 1) p left join booking b on b.id = ${t.bookingId}::uuid
    where b.id is not null or ${t.bookingId}::uuid is null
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
  await trace({
    action: t.kind,
    subject: { type: t.bookingId ? 'booking' : 'message', id: t.bookingId ?? t.subject },
    outcome: outcome === 'sent' || outcome === 'unclear' ? 'success' : outcome === 'held' ? 'held' : outcome === 'sending' ? 'pending' : 'failure',
    facts: { ...(t.code ? { code: t.code } : {}), channel, outcome, ...(t.audience === 'partner' ? { to: 'partner' } : {}), ...(error ? { error: safeSubject(error) } : {}) },
    kind: 'message'
  })
}

/** A message's name in the outbox log and the job log: never who it is for */
const nameOf = (t: { kind: string, code: string | null }) => t.code ? `${t.kind} for ${t.code}` : t.kind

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
  const r = await sendWhatsApp(phone, template, nameOf(t), { ref: claim.claimed })
  const went = r.status === 'sent' || r.status === 'unclear'
  // A notice can arrive before this line runs: its word (delivered, failed) is never put back to sent
  await getAdminDB().execute(sql`
    update message_log set
      status = case when status = 'sending' then ${r.status} else status end,
      provider_id = coalesce(${r.id ?? null}, provider_id), error = ${r.error ?? null}, error_code = coalesce(${r.code ?? null}::int, error_code),
      retry = ${!!r.retry}, cover_text = ${went ? sql`cover_text` : sql`null`}, sent_at = ${went ? sql`now()` : sql`null`}, updated_at = now()
    where id = ${claim.claimed}::uuid`)
  await auditMessage(t, 'whatsapp', r.status, r.error)
  if (r.code === OPTED_OUT) return { outcome: 'held', retry: false, error: r.error }
  return { outcome: r.status, retry: !!r.retry, error: r.error }
}

/** A text is about to go in place of a refused WhatsApp message: from here WhatsApp isn't tried again for it */
export async function markCovered (t: LogTarget, cover: string | null) {
  await getAdminDB().update(messageLog).set({ cover, ...(cover && cover !== 'sending' ? { coverText: null } : {}) }).where(and(eq(messageLog.kind, t.kind), eq(messageLog.subject, t.subject), eq(messageLog.channel, 'whatsapp')))
}

/**
 * One message to a phone: WhatsApp when it is on, else (or refused) a text,
 * each once however often a job runs, both in this ledger; with no template,
 * the text. `channel` is the
 * one it went by, or last tried.
 */
export async function sendToPhone (t: LogTarget, phone: string | null, template: WhatsAppTemplate | null, text: string): Promise<{ channel: 'whatsapp' | 'sms', outcome: WhatsAppOutcome }> {
  const words = gsmText(text)
  let refused = false
  if (phone) {
    const w = await sendTemplate(t, phone, template, words)
    if (['sent', 'unclear', 'held', 'sending'].includes(w.outcome)) return { channel: 'whatsapp', outcome: w.outcome }
    refused = w.outcome === 'failed'
  }
  const c = await claimLog(t, 'sms')
  if (c.claimed === null) return { channel: 'sms', outcome: outcomeOf(c.status) }
  // Marked before the text goes, as notifyGuest() does: WhatsApp isn't tried again once a text covers it
  if (refused) await markCovered(t, 'sending')
  const sms = phone ? await sendSms(phone, words, nameOf(t)) : { status: 'no_address' as const, error: 'No number' }
  const went = sms.status === 'sent' || sms.status === 'unclear'
  await getAdminDB().update(messageLog).set({ status: sms.status, error: sms.error ?? null, sentAt: went ? new Date() : null }).where(eq(messageLog.id, c.claimed))
  if (refused) await markCovered(t, sms.status === 'failed' || sms.status === 'not_configured' ? null : sms.status)
  await auditMessage(t, 'sms', sms.status, sms.error)
  return { channel: 'sms', outcome: sms.status }
}

/**
 * Where a message that wasn't delivered goes now: the guest's number on the
 * booking or their own share; a partner's business number, for its stop or a
 * change it was asked for; for one about no booking, the sign-up's number
 * unless forgotten since, someone's on a shared plan or asking to join one, whoever is on duty, a partner asked to pin its gate, or the team's.
 */
async function numberFor (row: { bookingId: string | null, lineId: string | null, audience: string | null, toHash: string | null, kind: string, subject: string }): Promise<string | null> {
  const db = getAdminDB()
  const id = /^[0-9a-f-]{36}/.exec(row.subject)?.[0] ?? null
  const found: Array<string | null> = row.kind === 'team_alert'
    ? attentionPhones()
    : ((row.kind === 'duty_page'
        // Whoever was called, while they are still on the roster (#1112)
        ? await db.execute(sql`select phone from duty_person where ended_at is null`)
        : row.kind === 'gate_ask'
        // The partner whose gate it is, while the link still works (#1307)
        ? await db.execute(sql`select pp.whatsapp_contact as phone from gate_ask a join product p on p.id = a.product_id join partner_profile pp on pp.organization_id = p.supplier_organization_id where a.id = ${id}::uuid and a.stopped_at is null and a.ends_at > now()`)
        : row.kind === 'occasion_open'
        ? await db.execute(sql`select phone from interest_signup where id = ${id}::uuid and forgotten_at is null`)
        : row.kind === 'guide_open'
        // Whoever asked about a place on the guide, unless forgotten since (#1128)
        ? await db.execute(sql`select phone from guide_wait where id = ${id}::uuid and forgotten_at is null`)
        : row.kind === 'tip_news'
        // Whoever sent the tip, unless their number was forgotten since (#1110)
        ? await db.execute(sql`select s.contact as phone from tip t join tip_spotter s on s.id = t.spotter_id where t.id = ${id}::uuid`)
        : row.kind === 'tip_late'
        // The same, while one of the tips it is about still waits: once they are answered, the answer goes instead (#1375)
        ? await db.execute(sql`select s.contact as phone from tip f join tip_spotter s on s.id = f.spotter_id where f.id = ${id}::uuid
            and exists (select 1 from tip t where t.spotter_id = f.spotter_id and t.verdict is null and t.asking is null and (t.received_at at time zone 'UTC')::date = (f.received_at at time zone 'UTC')::date)`)
        : row.kind.startsWith('plan_')
          ? await db.execute(sql`select phone from group_member where id::text = any(string_to_array(${row.subject}, ':')) and left_at is null union select phone from group_ask where id = ${id}::uuid`)
        : row.audience === 'partner'
          ? await db.execute(sql`select p.whatsapp_contact as phone from partner_profile p where p.organization_id in (
              select supplier_organization_id from booking_line where id = ${row.lineId}::uuid
              union select (s->>'organizationId')::uuid from weather_change c, jsonb_array_elements(c.suppliers) s where c.booking_id = ${row.bookingId}::uuid)`)
          : await db.execute(sql`select contact_phone as phone from booking where id = ${row.bookingId}::uuid union select phone from booking_payer where booking_id = ${row.bookingId}::uuid`)).rows as Array<{ phone: string | null }>).map(r => r.phone)
  // Only the number it was sent to: a contact changed or forgotten since gets nothing
  return found.find(p => p && contactHash(p) === row.toHash) ?? null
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
      (select code from booking b where b.id = m.booking_id) as code`)).rows[0] as { booking_id: string | null, line_id: string | null, audience: 'guest' | 'partner' | 'staff' | null, to_hash: string | null, kind: string, subject: string, text: string, code: string | null } | undefined
  if (!row) return 'nothing to cover'
  let phone: string | null
  try {
    phone = await numberFor({ bookingId: row.booking_id, lineId: row.line_id, audience: row.audience, toHash: row.to_hash, kind: row.kind, subject: row.subject })
  }
  catch (err) {
    // Nothing has gone: the sweep takes it again
    await db.update(messageLog).set({ cover: 'failed' }).where(eq(messageLog.id, logId))
    throw err
  }
  // Replied STOP since: nothing goes in place of a message that isn't about their booking (#715)
  if (phone && [...OPENING_KINDS, 'tip_news', 'tip_late'].includes(row.kind) && await hasStopped(phone)) phone = null
  const r = phone ? await sendSms(phone, gsmText(row.text), nameOf(row)) : { status: 'no_address' as const, error: 'The number changed, was removed or replied STOP' }
  await db.update(messageLog).set({ cover: r.status, ...(r.status === 'failed' ? {} : { coverText: null }) }).where(eq(messageLog.id, logId))
  await auditMessage({ bookingId: row.booking_id, code: row.code ?? '', audience: row.audience, kind: row.kind, subject: row.subject }, 'sms', r.status, r.error)
  return `${nameOf(row)}: covered by SMS, ${r.status}`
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
    if (e.code === OPTED_OUT) {
      await db.update(messageLog).set({ coverText: null }).where(eq(messageLog.id, row.id))
      return `${row.kind}: they turned these off`
    }
    // An occasion that opened can wait for the sweep, which checks that it still may go (#715)
    return OPENING_KINDS.includes(row.kind) ? `${row.kind}: not delivered` : coverBySms(row.id)
  }
  const rank: Record<string, number> = { sending: 0, unclear: 0, failed: 1, sent: 1, delivered: 2, read: 3 }
  if (!(e.status in rank) || e.status === 'failed' || rank[e.status]! <= (row.status === 'failed' && row.retry ? 0 : rank[row.status] ?? 9)) {
    if (!row.providerId) await db.update(messageLog).set({ providerId: e.id }).where(eq(messageLog.id, row.id))
    return `already ${row.status}`
  }
  const there = e.status === 'delivered' || e.status === 'read'
  await db.update(messageLog).set({
    status: e.status as MessageStatus, retry: false, providerId: e.id, error: null, errorCode: null,
    ...(there ? { deliveredAt: row.deliveredAt ?? at, coverText: null } : {}),
    ...(e.status === 'read' ? { readAt: at } : {})
  }).where(eq(messageLog.id, row.id))
  return `${row.kind}: ${e.status}`
}

/** Something somebody asked to hear about can be booked: an occasion (#715), a place on the guide (#1128). Not about a booking, so a STOP ends them, and a text in place of one waits for the sweep, which looks whether it still may go */
const OPENING_KINDS: readonly string[] = ['occasion_open', 'guide_open']

/** Worth a text soon when it hasn't arrived: an ask's clock is running, or it is about today */
export const URGENT_KINDS = ['partner_ask', 'trip_today', 'weather_alert', 'weather_move_answer', 'weather_change', 'partner_move', 'partner_change', 'team_alert', 'partner_chase', 'driver_ask', 'driver_details', 'duty_page', 'trip_news', 'hunt_ticket'] as const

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
 * less and less often. An ask, a move or a change already answered or out of
 * time, or a call to whoever is on duty that somebody took, gets none, nor does an
 * occasion that closed again, a driver who changed since or one asked for and given,
 * nor a question about a smaller car that has closed,
 * nor a hunt said to be on, or moved, that has been called off or has started since.
 * A call's text goes half way to the next person's turn, so it is still theirs to take.
 * Words kept for cover go after two days.
 */
export async function sweepCovers (t: CoverTimes): Promise<string[]> {
  const db = getAdminDB()
  const urgent = sql`m.kind in (${sql.join(URGENT_KINDS.map(k => sql`${k}`), sql`, `)})`
  const rows = (await db.execute(sql`
    select m.id from message_log m where m.channel = 'whatsapp' and m.cover_text is not null and (
      (m.cover is null and m.status = 'unclear' and m.updated_at < now() - make_interval(secs => ${STUCK_MS / 1000}))
      or (m.cover is null and m.status = 'sent' and ${urgent} and m.sent_at < now() - make_interval(mins => ${t.urgentMinutes}))
      or (m.cover is null and m.status = 'sent' and m.kind = 'duty_page' and m.sent_at < now() - (select make_interval(secs => c.wait_minutes * 30) from duty_call c where c.id::text = split_part(m.subject, ':', 1)))
      or (m.cover is null and m.status = 'sent' and ${t.daytime} and m.sent_at < now() - make_interval(hours => ${t.laterHours}))
      or (m.cover is null and m.status = 'failed' and m.kind in ('occasion_open', 'guide_open'))
      or (m.cover = 'failed' and m.updated_at < now() - greatest(interval '5 minutes', (now() - m.created_at) / 4)))
      and (m.kind not in ('partner_ask', 'partner_chase') or exists (select 1 from booking_line l where l.id = m.line_id and l.status = 'requested' and (l.partner_due_at is null or l.partner_due_at > now())))
      and (m.kind <> 'partner_move' or exists (select 1 from booking_line l join booking b on b.id = l.booking_id where l.id = m.line_id and l.move_answer is null and l.on_date > current_date and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid')
        and floor(extract(epoch from l.move_asked_at))::bigint::text = split_part(m.subject, ':', 2)))
      and (m.kind <> 'partner_change' or exists (select 1 from weather_change c, jsonb_array_elements(c.suppliers) s where c.id::text = split_part(m.subject, ':', 1) and c.status = 'asked' and s->>'organizationId' = split_part(m.subject, ':', 2) and s->>'answer' is null))
      and (m.kind <> 'duty_page' or exists (select 1 from duty_call c where c.id::text = split_part(m.subject, ':', 1) and c.status in ('calling', 'nobody')))
      and (m.kind <> 'driver_details' or exists (select 1 from trip_driver d join booking_line l on l.id = d.booking_line_id where m.subject = l.id::text || ':' || d.version::text || ':' || l.on_date::text))
      and (m.kind <> 'driver_ask' or exists (select 1 from booking_line l where l.id = m.line_id and l.status in ('held', 'quoted', 'accepted') and not exists (select 1 from trip_driver d where d.booking_line_id = l.id and not exists (select 1 from ride_car r where r.booking_line_id = l.id and r.ended_at is null and r.for_date <> l.on_date))))
      and (m.kind <> 'trip_news' or m.subject not like 'ride-car:%' or exists (select 1 from ride_car r where 'ride-car:' || r.id::text = m.subject and r.status = 'asked' and r.ended_at is null and r.ask_until > now()))
      and (m.kind <> 'gate_ask' or ${t.daytime} and exists (select 1 from gate_ask a where a.id::text = m.subject and a.stopped_at is null and a.used_at is null and a.ends_at > now()))
      and (m.kind <> 'hunt_ticket' or case when m.subject like 'on:%'
        then exists (select 1 from hunt_ticket h where h.id::text = split_part(m.subject, ':', 2) and h.status = 'going' and (h.on_date + h.starts::time) at time zone 'UTC' > now())
        else not exists (select 1 from hunt_ticket_booking x join hunt_ticket_booking y on y.ticket_id = x.ticket_id and y.booking_id = x.booking_id and y.created_at > x.created_at where x.id::text = m.subject) end)
      and (m.kind <> 'occasion_open' or ${t.daytime} and exists (select 1 from interest_signup i join theme t on t.id = i.theme_id where i.id::text = split_part(m.subject, ':', 1) and i.forgotten_at is null and t.opened_at is not null))
      and (m.kind <> 'guide_open' or ${t.daytime} and exists (select 1 from guide_wait w join guide_page g on g.id = w.page_id where w.id::text = split_part(m.subject, ':', 1) and w.forgotten_at is null and g.opened_at is not null))
    limit 50`)).rows as Array<{ id: string }>
  const out: string[] = []
  for (const r of rows) out.push(await coverBySms(r.id))
  await db.execute(sql`update message_log set cover_text = null where cover_text is not null and created_at < now() - interval '2 days'`)
  return out
}
