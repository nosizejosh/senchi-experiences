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
  /**
   * Sends one SMS to one number in +233… form; returns the provider's id.
   * Throws SmsRefused when the provider clearly said no (nothing went out, a retry is safe),
   * SmsUnclear when it may have gone out (a timeout, a dropped answer, a 5xx): never resent
   */
  send (to: string, text: string): Promise<{ id: string | null }>
}

export class SmsRefused extends Error {}
export class SmsUnclear extends Error {}

export interface SmsResult {
  /**
   * sent: the provider took it; unclear: it may have gone out, so it is never resent; held: the outbox kept it (D88);
   * not_configured: no provider, key or sender, or no route for the number; no_address: not a phone or not a Ghana mobile;
   * failed: the provider refused it, nothing went out
   */
  status: 'sent' | 'unclear' | 'held' | 'not_configured' | 'no_address' | 'failed'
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
        // The request may have reached Arkesel before the line dropped
        throw new SmsUnclear(`No answer from Arkesel: ${(err as Error).name}`, { cause: err })
      }
      const json = await res.json().catch(() => null) as { status?: string, message?: string, data?: unknown } | null
      if (res.ok && json?.status === 'success') {
        // The id comes as data.id or data[0].id; neither is required to count as sent
        const d = json.data as { id?: unknown } | { id?: unknown }[] | undefined
        const id = Array.isArray(d) ? d[0]?.id : d?.id
        return { id: id == null ? null : String(id) }
      }
      // A 4xx with a reason is a clear no (bad key, no credit, a bad number): nothing went out
      if (res.status >= 400 && res.status < 500 && json) throw new SmsRefused(`Arkesel refused (${res.status}): ${json.message ?? 'no reason given'}`)
      throw new SmsUnclear(`Unclear answer from Arkesel (${res.status})`)
    }
  }
}

/** A Ghana mobile number as +233 and nine digits from 2 or 5 (MTN, Telecel, AirtelTigo); `+233 0 24…` is read as `+233 24…` */
export function ghanaMobile (to: string): string | null {
  const n = to.replace(/^\+2330(\d{9})$/, '+233$1')
  return /^\+233[25]\d{8}$/.test(n) ? n : null
}

/** The provider for this number: Ghana only in Phase 0 (D102) */
export function smsRoute (to: string, s = smsSettings()): SmsAdapter | null {
  if (!ghanaMobile(to) || s.missing.length) return null
  return arkesel(s.apiKey, s.sender, s.base ?? undefined)
}

/**
 * Sends one SMS through the outbox. `label` names it in the outbox log
 * (e.g. "Receipt for SNCH-001"); the text itself is never logged.
 */
export async function sendSms (phone: string, text: string, label: string, env: Record<string, string | undefined> = process.env): Promise<SmsResult> {
  const n = normaliseAddress(phone)
  if (!n || n.includes('@')) return { status: 'no_address', error: 'Not a phone number' }
  const s = smsSettings(env)
  if (s.missing.length) return { status: 'not_configured', error: `Not set: ${s.missing.join(', ')}` }
  if (!n.startsWith('+233')) return { status: 'not_configured', error: 'No SMS route outside Ghana yet' }
  const to = ghanaMobile(n)
  if (!to) return { status: 'no_address', error: 'Not a Ghana mobile number' }
  if (heldRecipients(messagePolicy(env), to).length) {
    console.log(outboxLine('sms', [to], label))
    return { status: 'held', error: 'Held by the outbox: NUXT_MESSAGES_LIVE is off' }
  }
  try {
    const { id } = await smsRoute(to, s)!.send(to, text)
    return { status: 'sent', id }
  }
  catch (err) {
    const why = safeSubject((err as Error).message)
    return err instanceof SmsUnclear ? { status: 'unclear', error: `${why}; not resent in case it went` } : { status: 'failed', error: why }
  }
}

/**
 * Text as the networks' 160-character alphabet (GSM-7) carries it at one
 * unit a character: accents and Ghanaian letters become plain ones
 * (é→e, ɔ→o, ɛ→e, ŋ→n, GH₵→GHS), and anything else outside it is dropped,
 * so one odd character can't switch the message to the 70-character encoding.
 */
export function gsmText (text: string): string {
  return text.replace(/GH₵/g, 'GHS ').replace(/[ɔƆ]/g, m => m === 'ɔ' ? 'o' : 'O').replace(/[ɛƐ]/g, m => m === 'ɛ' ? 'e' : 'E').replace(/[ŋŊ]/g, m => m === 'ŋ' ? 'n' : 'N')
    .replace(/[‘’]/g, '\'').replace(/[“”]/g, '"').replace(/[–—−]/g, '-')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 \n!"#$%&'()*+,\-./:;<=>?@_]/g, '')
}
