import { ECDH } from 'node:crypto'
import { sendNotification, WebPushError } from 'web-push'
import { messagePolicy, mayDeliver, outboxLine, safeSubject } from './outbox'

/**
 * Web push to a guest's phone (#246, D149): reminders for a booking, to the
 * phones that asked for them on the booking page. An extra beside the
 * booking's messages, never instead of them (WhatsApp stays the main channel,
 * D10). Every push passes the outbox first (D88): until NUXT_MESSAGES_LIVE is
 * on, a booking's phones get a push only when its contact email or phone is
 * on NUXT_MESSAGES_ALLOWLIST; the rest are held and logged without the
 * subscription or the text.
 *
 * Settings (VAPID, the key pair that signs our pushes), read when sent:
 * NUXT_PUBLIC_PUSH_KEY (public, also given to the browser), NUXT_PUSH_PRIVATE_KEY
 * and NUXT_PUSH_SUBJECT (mailto: or https: contact the push services can use).
 */

export interface PushSubscriptionKeys { endpoint: string, p256dh: string, auth: string }
export interface PushMessage { title: string, body: string, url: string, tag: string }

/**
 * sent: the push service took it; gone: the phone unsubscribed or the
 * subscription expired (404/410), so it is ended; failed: refused, nothing went.
 */
export type PushResult = { status: 'sent' } | { status: 'gone' | 'failed' | 'held', error: string }

export function pushSettings (env: Record<string, string | undefined> = process.env) {
  const publicKey = String(env.NUXT_PUBLIC_PUSH_KEY || '').trim()
  const privateKey = String(env.NUXT_PUSH_PRIVATE_KEY || '').trim()
  const subject = String(env.NUXT_PUSH_SUBJECT || '').trim()
  const missing = [
    !/^[A-Za-z0-9_-]{80,100}$/.test(publicKey) && 'NUXT_PUBLIC_PUSH_KEY',
    !/^[A-Za-z0-9_-]{40,50}$/.test(privateKey) && 'NUXT_PUSH_PRIVATE_KEY',
    !/^(mailto:\S+@\S+|https:\/\/\S+)$/.test(subject) && 'NUXT_PUSH_SUBJECT (mailto: or https:)'
  ].filter(Boolean) as string[]
  return { publicKey, privateKey, subject, missing }
}

/**
 * The push services browsers use. The server sends to the endpoint a browser
 * gives it, so any other address is refused: otherwise the subscribe route
 * would make our server call any address someone typed (server-side request
 * forgery).
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge on Android, Samsung Internet, Opera
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^(?:[a-z0-9-]+\.)*push\.apple\.com$/, // Safari and iPhone home-screen apps (web.push.apple.com)
  /^[a-z0-9-]+\.notify\.windows\.com$/ // Edge on Windows
]

export function pushEndpointAllowed (endpoint: string) {
  let u: URL
  try {
    u = new URL(endpoint)
  }
  catch {
    return false
  }
  return u.protocol === 'https:' && !u.port && !u.username && !u.password && endpoint.length <= 1000 && PUSH_HOSTS.some(h => h.test(u.hostname))
}

/**
 * May these phones get a push now? Live, or the contact is on the allowlist
 * (D88). An album's anniversary note (D242) has no contact left by then: it
 * passes `allowlisted`, whether the member's number was on the allowlist
 * when they turned the note on.
 */
export function pushAllowed (contact: { email: string | null, phone: string | null, allowlisted?: boolean }, env: Record<string, string | undefined> = process.env) {
  const policy = messagePolicy(env)
  return policy.live || contact.allowlisted === true || [contact.email, contact.phone].some(a => !!a && mayDeliver(a, policy))
}

/** Logs a held push: the booking code and kind only */
export function pushHeldLine (label: string, count: number) {
  return outboxLine('push', [], label).replace('to=', `to=${count} phone${count === 1 ? '' : 's'}`)
}

/**
 * Sends one push to one phone, for a booking whose contact is `contact`.
 * Asks the outbox first, like email and SMS (D88): held unless live or the
 * contact is on the allowlist. Errors come back through `safeSubject()` and
 * never carry the endpoint.
 */
export async function sendPush (sub: PushSubscriptionKeys, msg: PushMessage, contact: { email: string | null, phone: string | null, allowlisted?: boolean }, env: Record<string, string | undefined> = process.env): Promise<PushResult> {
  if (!pushAllowed(contact, env)) return { status: 'held', error: 'Held by the outbox: NUXT_MESSAGES_LIVE is off' }
  const s = pushSettings(env)
  if (s.missing.length) return { status: 'failed', error: `Not set: ${s.missing.join(', ')}` }
  if (!pushEndpointAllowed(sub.endpoint)) return { status: 'gone', error: 'Not a push service address' }
  try {
    await sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(msg),
      {
        vapidDetails: { subject: s.subject, publicKey: s.publicKey, privateKey: s.privateKey },
        // Kept by the push service up to a day while the phone is off; a reminder older than that is no use
        TTL: 24 * 3600,
        urgency: 'normal',
        topic: msg.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32),
        timeout: 15_000
      }
    )
    return { status: 'sent' }
  }
  catch (err) {
    if (err instanceof WebPushError && (err.statusCode === 404 || err.statusCode === 410)) return { status: 'gone', error: `The push service says this phone is gone (${err.statusCode})` }
    const code = err instanceof WebPushError ? ` (${err.statusCode})` : ''
    return { status: 'failed', error: safeSubject(`Push refused${code}: ${(err as Error).message}`.replace(/https?:\/\/\S+/g, '[endpoint]')) }
  }
}

/** The Origin is the site's address, or https on the host this request came to */
export function sameSite(origin: string | undefined, site: string, host: string) {
  if (!origin) return false
  if (origin === site) return true
  try {
    const o = new URL(origin)
    return o.host === host && (o.protocol === 'https:' || /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(o.host))
  }
  catch {
    return false
  }
}

/** The phone's key must be a real P-256 point, or every push to it would fail */
export function validPhoneKey(k: string) {
  try {
    ECDH.convertKey(k.replace(/=+$/, ''), 'prime256v1', 'base64url', 'base64url', 'uncompressed')
    return true
  }
  catch {
    return false
  }
}
