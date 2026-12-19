import { createHmac } from 'node:crypto'

/**
 * Messages to real people are a one-way door (D88, docs/code/35-one-way-doors.md):
 * once sent, they can't be taken back. Every email, WhatsApp or SMS the server
 * sends passes through `heldRecipients()` first.
 *
 * - `NUXT_MESSAGES_LIVE=true` (set only where real guests are served): everyone gets it.
 * - Otherwise (local, CI, staging): only addresses on `NUXT_MESSAGES_ALLOWLIST`
 *   (comma-separated emails, `@domain`, or phone numbers in +233… form) and the
 *   super-admins in `NUXT_SUPER_ADMIN_EMAILS`. Anything else goes to the outbox:
 *   a log line with a keyed tag for each recipient, never the address itself
 *   (no guest contact details in logs).
 */
export interface MessagePolicy {
  live: boolean
  allow: string[]
}

export function messagePolicy (env: Record<string, string | undefined> = process.env): MessagePolicy {
  const list = [env.NUXT_MESSAGES_ALLOWLIST, env.NUXT_SUPER_ADMIN_EMAILS].filter(Boolean).join(',')
  return {
    live: env.NUXT_MESSAGES_LIVE === 'true',
    allow: list.split(',').map(normaliseEntry).filter(Boolean)
  }
}

/**
 * One address as stored or compared: an email lower-cased, taken from inside
 * "Name <a@b.c>" if written that way; a phone as +<digits>, with Ghana's local
 * 0XXXXXXXXX read as +233XXXXXXXXX. Anything else (two addresses in one string,
 * no address) is '' and never delivered to.
 */
export function normaliseAddress (a: string) {
  let s = String(a ?? '').trim().toLowerCase()
  const angled = s.match(/<([^<>]*)>\s*$/)
  if (angled) s = angled[1].trim()
  if (/[,;]/.test(s)) return ''
  if (s.includes('@')) return !/\s/.test(s) && s.split('@').length === 2 && !s.startsWith('@') ? s : ''
  if (/[^\d+()\-.\s]/.test(s)) return ''
  const digits = s.replace(/[^\d+]/g, '')
  if (/^0\d{9}$/.test(digits)) return `+233${digits.slice(1)}`
  return /^\+?\d{8,15}$/.test(digits) ? (digits.startsWith('+') ? digits : `+${digits}`) : ''
}

/** An allowlist entry: an address as above, or a whole domain as `@domain` */
const normaliseEntry = (e: string) => {
  const s = e.trim().toLowerCase()
  return /^@[a-z0-9.-]+\.[a-z]{2,}$/.test(s) ? s : normaliseAddress(s)
}

export function mayDeliver (address: string, policy: MessagePolicy) {
  if (policy.live) return true
  const a = normaliseAddress(address)
  if (!a) return false
  return policy.allow.some(x => x.startsWith('@') ? a.endsWith(x) : x === a)
}

type Recipients = string | string[] | null | undefined

/** The recipients that may not be sent to under this policy; empty means send */
export function heldRecipients (policy: MessagePolicy, ...lists: Recipients[]) {
  const all = lists.flatMap(l => (l == null ? [] : Array.isArray(l) ? l : [l]))
  if (!all.length) return []
  return all.filter(a => !mayDeliver(a, policy))
}

/** A short keyed tag for a recipient, so the outbox log can match repeats without holding the address */
export function recipientTag (address: string, key = process.env.NUXT_BETTER_AUTH_SECRET || 'outbox') {
  return createHmac('sha256', key).update(normaliseAddress(address)).digest('hex').slice(0, 10)
}

/** A subject safe to log: one line, no email addresses, no long digit runs (phones, codes) */
export function safeSubject (subject: string) {
  return subject.replace(/[\r\n\t]+/g, ' ').replace(/\S+@\S+/g, '[email]').replace(/\+?\d[\d -]{5,}\d/g, '[number]').replace(/"/g, "'").slice(0, 80)
}

/** The booking codes in a message's subject (SNCH-7KQ2MD), and nothing else of it: the code says which booking's
 * message was held, and a subject can name a guest ("Your gift card for Esi", #612) */
export function subjectRef (subject: string | undefined) {
  return [...new Set((subject ?? '').match(/\b[A-Z]{2,6}-[A-HJ-NP-Z2-9]{6}\b/g) ?? [])].join(',')
}

/** `label`: a fixed name the code writes ("Trip reminder for SNCH-1"), never a message's own subject, which can name a guest (#612) */
export function outboxLine (channel: 'email' | 'whatsapp' | 'sms' | 'push', recipients: string[], subject?: string) {
  const tags = recipients.map(r => recipientTag(r)).join(',')
  return `[outbox] ${channel} held, not sent (NUXT_MESSAGES_LIVE is off and ${recipients.length === 1 ? 'the recipient is' : 'recipients are'} not on NUXT_MESSAGES_ALLOWLIST): to=${tags}${subject ? ` subject="${safeSubject(subject)}"` : ''}`
}

/** What happened to a message, for the audit log: a held message is not a sent one */
export const sendStatus = (r: { data?: unknown, error?: unknown }) =>
  r.error ? 'failure' : (r.data as { id?: string } | null)?.id === 'outbox' ? 'held' : 'success'
