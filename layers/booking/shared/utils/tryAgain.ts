import { TRY_AGAIN_HOURS, TRY_AGAIN_MINUTES } from './weatherChange'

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
