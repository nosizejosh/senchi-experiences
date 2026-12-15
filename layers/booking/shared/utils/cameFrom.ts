/**
 * Where this phone's guest came from (#384, D112), kept on the phone and sent
 * with the booking (D100). The first tagged link wins for 30 days: a later
 * link with tags doesn't replace it, and after 30 days the next tagged link
 * starts again. Untagged visits change nothing. Tags only, cleaned by
 * `readAttribution()` (no email addresses or phone numbers).
 */
import { cleanAttribution, type Attribution } from './attribution'
import type { AiAssistant } from '../../../catalogue/shared/utils/aiTraffic'

export const CAME_FROM_KEY = 'senchi:came-from'
export const CAME_FROM_DAYS = 30

export interface CameFrom extends Attribution {
  /** When the link was first seen, ISO */
  at: string
}

/** Whether a kept record is still in its 30 days */
export function cameFromCurrent(saved: CameFrom | null | undefined, now: Date): saved is CameFrom {
  if (!saved || typeof saved.at !== 'string') return false
  const at = Date.parse(saved.at)
  return Number.isFinite(at) && now.getTime() - at < CAME_FROM_DAYS * 86_400_000 && now.getTime() >= at - 60_000
}

/** What to keep after a visit: the current record, else this link's tags, else nothing */
export function nextCameFrom(saved: CameFrom | null | undefined, read: Attribution | null, now: Date): CameFrom | null {
  if (cameFromCurrent(saved, now)) return saved
  return read ? { ...read, at: now.toISOString() } : null
}

/** What the booking sends: the tags of a current record, never its date */
export function cameFromTags(saved: CameFrom | null | undefined, now: Date): Attribution | null {
  if (!cameFromCurrent(saved, now)) return null
  return cleanAttribution(saved)
}

/**
 * A visit from an AI assistant (#122, D113): the link's own tags win; with none,
 * the assistant is the source and the medium is `ai`; a tagged link from an
 * assistant with no medium (ChatGPT adds utm_source=chatgpt.com) gets `ai` too.
 */
export function withAssistant(read: Attribution | null, assistant: AiAssistant | null): Attribution | null {
  if (!assistant) return read
  if (!read) return { source: assistant, medium: 'ai', campaign: null }
  return read.medium || read.source !== assistant ? read : { ...read, medium: 'ai' }
}
