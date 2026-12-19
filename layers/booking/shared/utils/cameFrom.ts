/**
 * Where this phone's guest came from (#384, D112), kept on the phone and sent
 * with the booking (D100). The first tagged link wins for the link window
 * (a setting since D171, 30 days at first): a later link with tags doesn't
 * replace it, and after the window the next tagged link starts again. Untagged visits change nothing. Tags only, cleaned by
 * `readAttribution()` (no email addresses or phone numbers).
 */
import { cleanAttribution, type Attribution } from './attribution'
import type { AiAssistant } from '../../../catalogue/shared/utils/aiTraffic'

export const CAME_FROM_KEY = 'senchi:came-from'
/** The link window's first value; the guest site reads the setting (System → Gift cards and codes, D171) */
export const CAME_FROM_DAYS = 30

export interface CameFrom extends Attribution {
  /** When the link was first seen, ISO */
  at: string
}

/** Whether a kept record is still inside the link window */
export function cameFromCurrent(saved: CameFrom | null | undefined, now: Date, days = CAME_FROM_DAYS): saved is CameFrom {
  if (!saved || typeof saved.at !== 'string') return false
  const at = Date.parse(saved.at)
  return Number.isFinite(at) && now.getTime() - at < days * 86_400_000 && now.getTime() >= at - 60_000
}

/** What to keep after a visit: the current record, else this link's tags, else nothing */
export function nextCameFrom(saved: CameFrom | null | undefined, read: Attribution | null, now: Date, days = CAME_FROM_DAYS): CameFrom | null {
  if (cameFromCurrent(saved, now, days)) return saved
  return read ? { ...read, at: now.toISOString() } : null
}

/** What the booking sends: the tags of a current record and how many whole days ago it was clicked (#62, D171), never its date */
export function cameFromTags(saved: CameFrom | null | undefined, now: Date, days = CAME_FROM_DAYS): (Attribution & { days: number }) | null {
  if (!cameFromCurrent(saved, now, days)) return null
  const tags = cleanAttribution(saved)
  return tags && { ...tags, days: Math.max(0, Math.floor((now.getTime() - Date.parse(saved.at)) / 86_400_000)) }
}

/** A partner's or affiliate's link (`?ref=`), for the price (#62, D171): its name and how many days ago it was clicked */
export function cameFromRef(tags: (Attribution & { days: number }) | null): { slug: string, days: number } | null {
  return tags?.medium === 'partner' && tags.source && /^[a-z0-9._-]{1,60}$/.test(tags.source) ? { slug: tags.source, days: tags.days } : null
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
