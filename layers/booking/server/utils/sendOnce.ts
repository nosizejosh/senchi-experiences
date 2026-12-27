/**
 * Messages to partners and staff that must not be lost (#949, D398): the row
 * in `message_log` first, then the send, so a server that stops in between,
 * or a provider that refuses, leaves something the minute's job takes up
 * again (`messageState()`). The caller marks its own record as told only once
 * nothing is left to try. Rows hold no address and no words.
 */
import { and, eq, inArray, sql } from 'drizzle-orm'
import { messageLog, moneyAttention } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { safeSubject } from '~~/server/utils/outbox'
import type { LogTarget } from '~~/server/utils/messageLog'
import { callNow, messageState, messageWent, openSince, type MessageRow } from '../../shared/utils/tryAgain'
import { TRY_AGAIN_MINUTES } from '../../shared/utils/weatherChange'
import { raiseAttention } from './attention'

export interface Sent {
  /** `waiting`: a later run looks again. `gave_up`: refused for a day. `done`: it went, or nothing more can be tried */
  state: 'done' | 'waiting' | 'gave_up'
  /** What this run's try came to, for the log and the booking's history; null when it didn't try */
  tried: string | null
  /** Someone has it (or the outbox kept it back, D88) */
  went: boolean
  /** When the message still being tried was first tried */
  since: Date | null
}

const rowsOf = (t: LogTarget, channels: Array<'email' | 'whatsapp' | 'sms'>): Promise<MessageRow[]> =>
  getAdminDB().select({ channel: messageLog.channel, status: messageLog.status, retry: messageLog.retry, cover: messageLog.cover, createdAt: messageLog.createdAt, updatedAt: messageLog.updatedAt }).from(messageLog)
    .where(and(eq(messageLog.kind, t.kind), eq(messageLog.subject, t.subject), inArray(messageLog.channel, channels)))

const settled = (rows: MessageRow[], tried: string | null): Sent => {
  const s = messageState(rows, new Date())
  return { state: s === 'gave_up' || s === 'done' ? s : s === 'new' ? 'done' : 'waiting', tried, went: messageWent(rows), since: openSince(rows) }
}

/**
 * One email. `send` answers as `emailOutcome()` does: sent, held, no_address,
 * not_configured, repeat, or "failed: why". Its Resend key must be the same
 * on every try.
 */
export async function emailOnce(t: LogTarget & { bookingId: string }, send: () => Promise<string>): Promise<Sent> {
  const db = getAdminDB()
  const had = await rowsOf(t, ['email'])
  const state = messageState(had, new Date())
  if (state !== 'new' && state !== 'due') return settled(had, null)
  // The row first. One run at a time has it: another's is there already, or was tried less than 10 minutes ago
  const [mine] = (await db.execute(sql`
    insert into message_log (id, organization_id, booking_id, line_id, audience, kind, subject, channel)
    select gen_random_uuid(), b.organization_id, b.id, ${t.lineId ?? null}::uuid, ${t.audience}, ${t.kind}, ${t.subject}, 'email' from booking b where b.id = ${t.bookingId}::uuid
    on conflict (kind, subject, channel) do update set status = 'sending', error = null, updated_at = now()
      where message_log.status in ('sending', 'failed') and message_log.updated_at < now() - make_interval(mins => ${TRY_AGAIN_MINUTES})
    returning id`)).rows as Array<{ id: string }>
  if (!mine) return { state: 'waiting', tried: null, went: false, since: openSince(had) }
  let got = await send().catch((err: Error) => `failed: ${safeSubject(String(err.message)).slice(0, 80)}`)
  // Its key went before with other words: after a crash that one got there; after a clear refusal nobody can say, so it stays refused (D361)
  if (got === 'repeat') got = had[0]?.status === 'failed' ? 'failed: the same key was used with other words' : 'sent'
  const failed = got.startsWith('failed')
  await db.execute(sql`update message_log set status = ${failed ? 'failed' : got}, error = ${failed ? got : null}, sent_at = ${got === 'sent' ? sql`now()` : sql`null`}, updated_at = now() where id = ${mine.id}::uuid`)
  return { state: failed ? 'waiting' : 'done', tried: got, went: got === 'sent' || got === 'held', since: failed ? openSince(had) ?? new Date() : null }
}

/** One message to a phone, by `sendToPhone()` or `sendTemplate()`, which write its rows; only when it is time */
export async function phoneOnce(t: LogTarget, send: () => Promise<{ channel: string, outcome: string }>): Promise<Sent> {
  const had = await rowsOf(t, ['whatsapp', 'sms'])
  const state = messageState(had, new Date())
  if (state !== 'new' && state !== 'due') return settled(had, null)
  const got = await send().catch((err: Error) => ({ channel: 'phone', outcome: `failed: ${safeSubject(String(err.message)).slice(0, 80)}` }))
  // WhatsApp off, and no text may stand in for it: nothing was tried, and no row says so
  const tried = got.outcome === 'skipped' ? null : `${got.channel} ${got.outcome === 'unclear' ? 'sent' : got.outcome}`
  return settled(await rowsOf(t, ['whatsapp', 'sms']), tried)
}

/** Whether a person should say it instead: a day of refusals, or an hour of them with the stop's day too close to wait for that (`callNow()`) */
export const needsCall = (x: Sent, stopDay: string) => !x.went && (x.state === 'gave_up' || (x.state === 'waiting' && callNow(x.since, stopDay, new Date())))

/**
 * Nobody has it: a person says it instead, raised once (System → Payments,
 * card 8). False when the item isn't on record (`raiseAttention()` never
 * throws), so the caller looks again on the next run rather than losing it.
 */
export async function raiseUntold(key: string, bookingCode: string, detail: string, amountPesewas: number | null = null): Promise<boolean> {
  const dedupeKey = `untold:${key}`
  const onRecord = () => getAdminDB().$count(moneyAttention, eq(moneyAttention.dedupeKey, dedupeKey))
  if (await onRecord()) return true
  await raiseAttention({ kind: 'notice_failed', key: dedupeKey, bookingCode, amountPesewas, detail })
  return !!await onRecord()
}
