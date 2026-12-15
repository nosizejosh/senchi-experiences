import { heldRecipients, messagePolicy, normaliseAddress, outboxLine, safeSubject } from './outbox'

/**
 * SMS for Ghana (#44, D102): the fallback that carries a message when there
 * is no email (and WhatsApp isn't approved). One provider per country, chosen
 * by settings, so a second Ghana provider or another country is one adapter
 * more. Every send passes the outbox first (D88): until NUXT_MESSAGES_LIVE is
 * on, only the allowlist gets an SMS and the rest is held. Phone numbers and
 * message text never go in a log; errors are passed through safeSubject().
 */

export interface SmsAdapter {
  name: string
  /** Sends one SMS to one number in +233… form; returns the provider's id, or throws a short reason */
  send (to: string, text: string): Promise<{ id: string | null }>
}

export interface SmsResult {
  /** sent: the provider took it; held: the outbox kept it (D88); not_configured: no provider, key or sender, or no route for the number */
  status: 'sent' | 'held' | 'not_configured' | 'no_address' | 'failed'
  id?: string | null
  error?: string
}

/** Our sender ID as the networks show it: 3–11 letters or digits, registered with the provider (NCA rules) */
export const SENDER_ID = /^[A-Za-z0-9]{3,11}$/

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/

/**
 * Settings, read when a message is sent so a change needs a restart, not a release.
 * `NUXT_SMS_API_BASE` (a stand-in provider for tests) is honoured only on
 * localhost and only while messages aren't live.
 */
export function smsSettings (env: Record<string, string | undefined> = process.env) {
  const provider = String(env.NUXT_SMS_PROVIDER || '').trim().toLowerCase()
  const apiKey = String(env.NUXT_SMS_API_KEY || '').trim()
  const sender = String(env.NUXT_SMS_SENDER_ID || '').trim()
  const override = String(env.NUXT_SMS_API_BASE || '').trim().replace(/\/$/, '')
  const base = override && LOCAL.test(override) && env.NUXT_MESSAGES_LIVE !== 'true' ? override : null
  const missing = [
    provider !== 'arkesel' && 'NUXT_SMS_PROVIDER (arkesel)',
    !apiKey && 'NUXT_SMS_API_KEY',
    !SENDER_ID.test(sender) && 'NUXT_SMS_SENDER_ID (3-11 letters or digits)'
  ].filter(Boolean) as string[]
  return { provider, apiKey, sender, base, missing }
}

/** Arkesel's SMS API v2: one POST, the key in an `api-key` header, numbers as 233XXXXXXXXX */
export function arkesel (apiKey: string, sender: string, base = 'https://sms.arkesel.com'): SmsAdapter {
  return {
    name: 'arkesel',
    async send (to, text) {
      let res: Response
      try {
        res = await fetch(`${base}/api/v2/sms/send`, {
          method: 'POST',
          headers: { 'api-key': apiKey, 'content-type': 'application/json', 'accept': 'application/json' },
          body: JSON.stringify({ sender, message: text, recipients: [to.replace(/^\+/, '')] }),
          signal: AbortSignal.timeout(15_000)
        })
      }
      catch (err) {
        throw new Error(`Arkesel unreachable: ${(err as Error).name}`, { cause: err })
      }
      const json = await res.json().catch(() => null) as { status?: string, message?: string, data?: unknown } | null
      if (!res.ok || json?.status !== 'success') throw new Error(`Arkesel refused (${res.status}): ${json?.message ?? 'no reason given'}`)
      // The id comes as data.id or data[0].id; neither is required to count as sent
      const d = json.data as { id?: unknown } | { id?: unknown }[] | undefined
      const id = Array.isArray(d) ? d[0]?.id : d?.id
      return { id: id == null ? null : String(id) }
    }
  }
}

/** The provider for this number: Ghana only in Phase 0 (D102) */
export function smsRoute (to: string, s = smsSettings()): SmsAdapter | null {
  if (!to.startsWith('+233') || s.missing.length) return null
  return arkesel(s.apiKey, s.sender, s.base ?? undefined)
}

/**
 * Sends one SMS through the outbox. `label` names it in the outbox log
 * (e.g. "Receipt for SNCH-001"); the text itself is never logged.
 */
export async function sendSms (phone: string, text: string, label: string, env: Record<string, string | undefined> = process.env): Promise<SmsResult> {
  const to = normaliseAddress(phone)
  if (!to || to.includes('@')) return { status: 'no_address', error: 'Not a phone number' }
  const s = smsSettings(env)
  if (s.missing.length) return { status: 'not_configured', error: `Not set: ${s.missing.join(', ')}` }
  const route = smsRoute(to, s)
  if (!route) return { status: 'not_configured', error: 'No SMS route outside Ghana yet' }
  if (heldRecipients(messagePolicy(env), to).length) {
    console.log(outboxLine('sms', [to], label))
    return { status: 'held', error: 'Held by the outbox: NUXT_MESSAGES_LIVE is off' }
  }
  try {
    const { id } = await route.send(to, text)
    return { status: 'sent', id }
  }
  catch (err) {
    return { status: 'failed', error: safeSubject((err as Error).message) }
  }
}
