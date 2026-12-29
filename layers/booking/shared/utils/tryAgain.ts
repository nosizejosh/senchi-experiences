import { CALL_AFTER_MINUTES, CALL_ROOM_HOURS, TRY_AGAIN_HOURS, TRY_AGAIN_MINUTES } from './weatherChange'

/** One channel's row in `message_log`, as `messageState()` reads it */
export interface MessageRow { channel: string, status: string, retry: boolean, cover: string | null, createdAt: Date, updatedAt: Date }

/** `new`: never begun. `due`: a crash or a refusal left it, and it is time to try again. `waiting`: not yet. `gave_up`: a day of tries. `done`: it went, or nothing more can be tried */
export type MessageState = 'new' | 'due' | 'waiting' | 'gave_up' | 'done'

const WENT = new Set(['sent', 'delivered', 'read', 'unclear', 'held'])
export const messageWent = (rows: MessageRow[]) => rows.some(r => WENT.has(r.status) || WENT.has(r.cover ?? ''))

/**
 * Where one message to a partner or to staff stands (#949, D398), from its
 * rows: one for an email, WhatsApp's and the text's for a phone. A row left
 * `sending` (the server stopped) or `failed` (refused) is tried again after 10
 * minutes and then less and less often, for 23 hours: the times of a change's
 * outcome (D361), inside the 24 Resend drops a repeat for. A WhatsApp message
 * Meta refused for good isn't.
 */
export function messageState(rows: MessageRow[], now: Date): MessageState {
  if (!rows.length) return 'new'
  if (messageWent(rows)) return 'done'
  const open = rows.filter(r => r.status === 'sending' || (r.status === 'failed' && (r.channel !== 'whatsapp' || r.retry)))
  if (!open.length) return 'done'
  const age = now.getTime() - Math.min(...open.map(r => r.createdAt.getTime()))
  if (age >= TRY_AGAIN_HOURS * 3_600_000) return 'gave_up'
  const quiet = now.getTime() - Math.max(...open.map(r => r.updatedAt.getTime()))
  return quiet >= Math.max(TRY_AGAIN_MINUTES * 60_000, age / 4) ? 'due' : 'waiting'
}

/** When the oldest message still open was first tried; null with none open */
export const openSince = (rows: MessageRow[]): Date | null => {
  const open = rows.filter(r => !WENT.has(r.status) && ['sending', 'failed'].includes(r.status))
  return open.length ? new Date(Math.min(...open.map(r => r.createdAt.getTime()))) : null
}

/**
 * Whether a person should call rather than wait for a day of tries (#949,
 * D398): it has been refused for an hour, and a day of tries would end less
 * than 12 hours before the stop's day, or after it. An ask about tomorrow's
 * stop ends at midnight, whatever the hour it was asked, and by 23:00 there is
 * nobody to ring. The tries go on meanwhile.
 */
export const callNow = (since: Date | null, stopDay: string, now: Date): boolean =>
  !!since && now.getTime() - since.getTime() >= CALL_AFTER_MINUTES * 60_000 && since.getTime() + (TRY_AGAIN_HOURS + CALL_ROOM_HOURS) * 3_600_000 > Date.parse(`${stopDay}T00:00:00Z`)

/**
 * The same for a message that must be acted on by an hour, not a day (#1007,
 * D462): a partner's ask before its deadline, an order before it is due. It
 * has been refused for an hour, or for half the time there was when that is
 * less, so a person has the other half.
 */
export const callSoon = (since: Date | null, by: Date, now: Date): boolean =>
  !!since && now.getTime() - since.getTime() >= Math.min(CALL_AFTER_MINUTES * 60_000, (by.getTime() - since.getTime()) / 2)
