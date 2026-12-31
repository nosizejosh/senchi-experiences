import { createHmac, timingSafeEqual } from 'node:crypto'
import { heldRecipients, messagePolicy, normaliseAddress, outboxLine, safeSubject } from './outbox'
import { brandSource, brandValues } from '../../layers/themes/shared/utils/siteBrand'

/**
 * WhatsApp through Meta's Cloud API, with no reseller in between (#43, D15,
 * D238, D299). Off until `NUXT_WHATSAPP_ENABLED=true` and every setting
 * below is there (the verified number, #29): until then nothing here is
 * called and messages go by SMS and email as before. Every send passes the
 * outbox first (D88). Numbers, message text and the token never go in a
 * log; Meta's errors are passed through safeSubject().
 */

/** Meta's version of the Graph API; NUXT_WHATSAPP_API_VERSION overrides it when Meta retires one */
const DEFAULT_VERSION = 'v25.0'
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/

/** Settings, read when used so a change needs a restart, not a release */
export function whatsappSettings (env: Record<string, string | undefined> = process.env) {
  const read = (k: string) => String(env[k] || '').trim()
  const token = read('NUXT_WHATSAPP_ACCESS_TOKEN')
  const phoneNumberId = read('NUXT_WHATSAPP_PHONE_NUMBER_ID')
  const accountId = read('NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID')
  const appSecret = read('NUXT_WHATSAPP_APP_SECRET')
  const verifyToken = read('NUXT_WHATSAPP_VERIFY_TOKEN')
  const version = /^v\d{2}\.\d$/.test(read('NUXT_WHATSAPP_API_VERSION')) ? read('NUXT_WHATSAPP_API_VERSION') : DEFAULT_VERSION
  // A stand-in for tests: only on localhost, never while messages are live or in production
  const override = read('NUXT_WHATSAPP_API_BASE').replace(/\/$/, '')
  const standIn = LOCAL.test(override) && env.NUXT_MESSAGES_LIVE !== 'true' && env.NUXT_SITE_ENV !== 'production'
  const missing = [
    !token && 'NUXT_WHATSAPP_ACCESS_TOKEN',
    !/^\d{5,20}$/.test(phoneNumberId) && 'NUXT_WHATSAPP_PHONE_NUMBER_ID',
    !appSecret && 'NUXT_WHATSAPP_APP_SECRET',
    verifyToken.length < 16 && 'NUXT_WHATSAPP_VERIFY_TOKEN (16 characters or more)',
    // Every message says the name (D355, #884): never the code's own when none is set
    brandSource(brandValues(env)) === 'missing' && 'NUXT_PUBLIC_BRAND_NAME'
  ].filter(Boolean) as string[]
  const enabled = env.NUXT_WHATSAPP_ENABLED === 'true'
  return { enabled, on: enabled && !missing.length, token, phoneNumberId, accountId, appSecret, verifyToken, missing, standIn, base: `${standIn ? override : 'https://graph.facebook.com'}/${version}` }
}

/** WhatsApp sends and receives: the switch and every setting */
export const whatsappOn = (env: Record<string, string | undefined> = process.env) => whatsappSettings(env).on

/** One approved template, filled in: its body's {{1}}, {{2}}… in order, and its buttons */
export interface WhatsAppTemplate {
  type: 'template'
  name: string
  body: string[]
  /** The part of the button's address after the site's own (its {{1}}) */
  link?: string
  /** What Meta sends back when each quick reply is tapped, in the template's order */
  replies?: string[]
}

/** Free words, allowed only in the 24 hours after the person last wrote (Meta's rule) */
export type WhatsAppReply =
  | { type: 'text', text: string }
  | { type: 'buttons', text: string, buttons: Array<{ id: string, title: string }> }
  | { type: 'list', text: string, button: string, rows: Array<{ id: string, title: string }> }

export type WhatsAppContent = WhatsAppTemplate | WhatsAppReply

export interface WhatsAppResult {
  /**
   * sent: Meta took it (delivery comes later, on the webhook); unclear: it may have gone out;
   * held: the outbox kept it (D88); not_configured: off, or a setting missing; no_address: not a number;
   * failed: Meta refused it, nothing went out
   */
  status: 'sent' | 'unclear' | 'held' | 'not_configured' | 'no_address' | 'failed'
  id?: string | null
  error?: string
  /** Meta's error code */
  code?: number | null
  /** A refusal that may pass later: a rate limit, Meta down */
  retry?: boolean
}

/** Meta's codes that pass by themselves: throttled or down. Everything else is final (its error-code page, read 24 Dec 2026) */
const RETRY_CODES = new Set([4, 80007, 130429, 131016, 131056, 131057, 133004])

/** A template value as Meta takes it: one line, no tabs, no runs of spaces, never empty */
export function templateValue (s: string, max = 400): string {
  const one = String(s ?? '').replace(/\s+/g, ' ').trim()
  return (one.length > max ? `${one.slice(0, max - 1)}…` : one) || '-'
}

/** The request body Meta takes. `to` is a number in +233… form, or a business-scoped user id when the person hides their number */
export function whatsappBody (to: string, c: WhatsAppContent, ref?: string): Record<string, unknown> {
  const who = to.startsWith('+') ? { recipient_type: 'individual', to: to.slice(1) } : { recipient: to }
  const base = { messaging_product: 'whatsapp', ...who, ...(ref ? { biz_opaque_callback_data: ref } : {}) }
  if (c.type === 'text') return { ...base, type: 'text', text: { preview_url: false, body: c.text.slice(0, 4096) } }
  if (c.type === 'buttons') {
    return { ...base, type: 'interactive', interactive: { type: 'button', body: { text: c.text.slice(0, 1024) }, action: { buttons: c.buttons.map(b => ({ type: 'reply', reply: { id: b.id, title: b.title.slice(0, 20) } })) } } }
  }
  if (c.type === 'list') {
    return { ...base, type: 'interactive', interactive: { type: 'list', body: { text: c.text.slice(0, 1024) }, action: { button: c.button.slice(0, 20), sections: [{ title: 'Choose one', rows: c.rows.map(r => ({ id: r.id, title: r.title.slice(0, 24) })) }] } } }
  }
  const replies = c.replies ?? []
  const components: unknown[] = [
    ...(c.body.length ? [{ type: 'body', parameters: c.body.map(text => ({ type: 'text', text: templateValue(text) })) }] : []),
    ...replies.map((payload, i) => ({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload }] })),
    ...(c.link != null ? [{ type: 'button', sub_type: 'url', index: String(replies.length), parameters: [{ type: 'text', text: c.link }] }] : [])
  ]
  return { ...base, type: 'template', template: { name: c.name, language: { code: 'en' }, components } }
}

/** A number in +<country><number> form, or a business-scoped user id (GH.1234…); null for anything else */
export function whatsappAddress (to: string): string | null {
  const s = String(to ?? '').trim()
  if (/^[A-Z]{2}\.[A-Za-z0-9.]{5,128}$/.test(s)) return s
  const n = normaliseAddress(s)
  return n.startsWith('+') ? n : null
}

/**
 * Sends one WhatsApp message through the outbox. `label` names it in the
 * outbox log ("Receipt for SNCH-001"); `ref` comes back on its delivery
 * notices, so one with no clear answer can still be matched. A hidden
 * number (a user id) can't be on the allowlist, so it is held unless live.
 */
export async function sendWhatsApp (phone: string, content: WhatsAppContent, label: string, opts: { ref?: string, env?: Record<string, string | undefined> } = {}): Promise<WhatsAppResult> {
  const env = opts.env ?? process.env
  const s = whatsappSettings(env)
  if (!s.on) return { status: 'not_configured', error: s.enabled ? `Not set: ${s.missing.join(', ')}` : 'WhatsApp is off' }
  const to = whatsappAddress(phone)
  if (!to) return { status: 'no_address', error: 'Not a phone number' }
  if (heldRecipients(messagePolicy(env), to).length) {
    console.log(outboxLine('whatsapp', [to], label))
    return { status: 'held', error: 'Held by the outbox: NUXT_MESSAGES_LIVE is off' }
  }
  let res: Response
  try {
    res = await fetch(`${s.base}/${s.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'authorization': `Bearer ${s.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(whatsappBody(to, content, opts.ref)),
      signal: AbortSignal.timeout(15_000)
    })
  }
  catch (err) {
    // It may have reached Meta before the line dropped: never sent again by itself
    return { status: 'unclear', error: `No answer from Meta: ${(err as Error).name}` }
  }
  const json = await res.json().catch(() => null) as { messages?: Array<{ id?: string }>, error?: { code?: number, message?: string, error_data?: { details?: string } } } | null
  const id = json?.messages?.[0]?.id
  if (res.ok && id) return { status: 'sent', id }
  // An error Meta spells out means it took nothing, whatever the HTTP status
  if (json?.error) {
    const code = Number(json.error.code) || null
    return { status: 'failed', code, retry: code != null && RETRY_CODES.has(code), error: safeSubject(`Meta refused (${code ?? res.status}): ${json.error.error_data?.details || json.error.message || 'no reason given'}`) }
  }
  return { status: 'unclear', error: `Unclear answer from Meta (${res.status})` }
}

/** The account's templates and their approval, by name; null when Meta can't be asked (no account id, a refusal) */
export async function templateStatuses (env: Record<string, string | undefined> = process.env): Promise<Record<string, string> | null> {
  const s = whatsappSettings(env)
  if (!s.token || !/^\d{5,20}$/.test(s.accountId)) return null
  try {
    const res = await fetch(`${s.base}/${s.accountId}/message_templates?fields=name,status&limit=200`, { headers: { authorization: `Bearer ${s.token}` }, signal: AbortSignal.timeout(8_000) })
    const json = await res.json() as { data?: Array<{ name: string, status: string }> }
    return res.ok && json.data ? Object.fromEntries(json.data.map(t => [t.name, t.status])) : null
  }
  catch {
    return null
  }
}

/** Sends one template to Meta for approval; nothing reaches a guest */
export async function submitTemplate (definition: Record<string, unknown>, env: Record<string, string | undefined> = process.env): Promise<{ ok: boolean, error?: string }> {
  const s = whatsappSettings(env)
  if (!s.token || !/^\d{5,20}$/.test(s.accountId)) return { ok: false, error: 'Not set: NUXT_WHATSAPP_ACCESS_TOKEN, NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID' }
  try {
    const res = await fetch(`${s.base}/${s.accountId}/message_templates`, { method: 'POST', headers: { 'authorization': `Bearer ${s.token}`, 'content-type': 'application/json' }, body: JSON.stringify(definition), signal: AbortSignal.timeout(15_000) })
    const json = await res.json().catch(() => null) as { error?: { message?: string, error_user_msg?: string } } | null
    return res.ok ? { ok: true } : { ok: false, error: safeSubject(json?.error?.error_user_msg || json?.error?.message || `Meta answered ${res.status}`) }
  }
  catch (err) {
    return { ok: false, error: `No answer from Meta: ${(err as Error).name}` }
  }
}

/** Whether a webhook call is Meta's: X-Hub-Signature-256 is the raw body's HMAC with the app secret */
export function verifyWhatsAppSignature (rawBody: Buffer, header: string | undefined, appSecret: string): boolean {
  const got = /^sha256=([0-9a-f]{64})$/.exec(String(header ?? ''))?.[1]
  if (!got || !appSecret) return false
  return timingSafeEqual(Buffer.from(got, 'hex'), createHmac('sha256', appSecret).update(rawBody).digest())
}

/** A person's number (or hidden-number id) as a keyed hash, to match without holding it: the log, STOPs and chats use it */
export function contactHash (contact: string, key = process.env.NUXT_BETTER_AUTH_SECRET || 'whatsapp'): string {
  return createHmac('sha256', key).update(`whatsapp-contact:${whatsappAddress(contact) ?? contact}`).digest('hex')
}

/** Where Meta keeps what people send: nothing else is ever asked with our token */
const MEDIA_HOSTS = /^https:\/\/(?:[a-z0-9-]+\.)*(?:fbsbx\.com|fbcdn\.net|whatsapp\.net|facebook\.com)\//
/** Meta's own most for a photo is 5 MB */
const MEDIA_MOST = 6 * 1024 * 1024

/**
 * A photo somebody sent, by Meta's id for it (#1110): its address first, then
 * the bytes, both with our token. Null when it is gone, isn't a photo or is
 * too large; it throws when Meta can't be reached, so a job tries again.
 */
export async function fetchWhatsAppPhoto (id: string, env: Record<string, string | undefined> = process.env): Promise<Uint8Array | null> {
  const s = whatsappSettings(env)
  if (!s.on || !/^[\w-]{1,100}$/.test(id)) return null
  const ask = async (url: string) => {
    const r = await fetch(url, { headers: { authorization: `Bearer ${s.token}` }, redirect: 'error', signal: AbortSignal.timeout(20_000) })
    if (r.status >= 500 || r.status === 429) throw new Error(`Meta answered ${r.status} for a photo`)
    return r.ok ? r : null
  }
  const about = await ask(`${s.base}/${id}`)
  const { url, mime_type: type, file_size: size } = about ? await about.json() as { url?: string, mime_type?: string, file_size?: number } : {}
  const ours = !!url && (MEDIA_HOSTS.test(url) || (s.standIn && url.startsWith(`${new URL(s.base).origin}/`)))
  if (!ours || !/^image\//.test(type ?? '') || Number(size ?? 0) > MEDIA_MOST) return null
  const bytes = new Uint8Array(await (await ask(url))?.arrayBuffer() ?? new ArrayBuffer(0))
  return bytes.length && bytes.length <= MEDIA_MOST ? bytes : null
}
