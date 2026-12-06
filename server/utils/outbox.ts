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
    allow: list.split(',').map(a => normaliseAddress(a)).filter(Boolean)
  }
}

/** Lower-case emails; phone numbers as digits with a leading + */
export function normaliseAddress (a: string) {
  const s = a.trim().toLowerCase()
  if (s.includes('@')) return s
  const digits = s.replace(/[^\d+]/g, '')
  return digits ? (digits.startsWith('+') ? digits : `+${digits}`) : ''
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

export function outboxLine (channel: 'email' | 'whatsapp' | 'sms', recipients: string[], subject?: string) {
  const tags = recipients.map(r => recipientTag(r)).join(',')
  return `[outbox] ${channel} held, not sent (NUXT_MESSAGES_LIVE is off and ${recipients.length === 1 ? 'the recipient is' : 'recipients are'} not on NUXT_MESSAGES_ALLOWLIST): to=${tags}${subject ? ` subject="${subject.slice(0, 120)}"` : ''}`
}
