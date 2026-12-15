import { logAuditEvent } from './auditLogger'
import { resendInstance } from './drivers'
import { safeSubject } from './outbox'
import { sendSms } from './sms'

/**
 * One dispatcher for every message to a guest (#401, D148, TRD T8).
 *
 * The channels, in order:
 * 1. **WhatsApp** to the phone, once it is approved. Until #29's number and
 *    #43's templates exist there is no WhatsApp sender, so it is skipped and
 *    the message falls through to the next two.
 * 2. **Email** to the address, as the copy.
 * 3. **SMS** to the phone, only when nothing else got through: WhatsApp
 *    didn't send and the email wasn't sent or held (no email, a refusal, or
 *    email not set up). SMS costs per part and is the fallback (D102).
 *
 * Each message goes once per channel: the caller's ledger claims a channel
 * before sending (a repeat finds it sent, held or being sent and stays out).
 * Everything passes the outbox (D88) through `resendInstance` and `sendSms()`;
 * a held message is final and counts as reached, so staging never falls
 * through to a second channel. Each attempt writes one audit row (category
 * `messages`) with the channel and status, never an address or the text.
 *
 * A clear refusal on any channel is marked `failed` and, after the other
 * channels have had their turn, thrown as `MessageRetry` so the caller's
 * job tries again; a retry sends only the channels that failed.
 */

export type Channel = 'whatsapp' | 'email' | 'sms'

/**
 * What happened on one channel. `unclear`: the provider may have sent it, so
 * it counts as sent and is never resent (stored as sent with the reason).
 * `sending`: another job has it. `skipped`: no sender for the channel yet.
 */
export type Outcome = 'sent' | 'unclear' | 'held' | 'sending' | 'no_address' | 'not_configured' | 'failed' | 'skipped'

/** A message's text per channel; `missing` names the settings a channel can't go without */
export type EmailContent = { subject: string, text: string, from: string, idempotencyKey: string } | { missing: string[] }
export type SmsContent = { text: string, label: string } | { missing: string[] }
export interface Content { email: () => EmailContent, sms: () => SmsContent }

/** Where one message is recorded, once per channel (the receipt table for receipts) */
export interface Ledger {
  /** Takes the channel for this send; otherwise the status it already has */
  claim (channel: Exclude<Channel, 'whatsapp'>): Promise<{ claimed: true } | { claimed: false, status: string }>
  /** Records the outcome on a claimed channel; `unclear` is stored as sent with its reason */
  mark (channel: Exclude<Channel, 'whatsapp'>, status: 'sent' | 'held' | 'no_address' | 'not_configured' | 'failed', extra?: { providerId?: string | null, error?: string | null, sentAt?: Date | null }): Promise<void>
}

/** The guest kinds this sends today; #43 adds the TRD's booking messages */
export type GuestMessageKind = 'payment_receipt' | 'refund_receipt'

export interface GuestMessage {
  kind: GuestMessageKind
  /** For logs and the audit row: the booking's id and code */
  booking: { id: string, code: string }
  /** The payer's own address and phone (the organiser's are the booking's contact) */
  to: { email: string | null, phone: string | null }
  content: Content
  ledger: Ledger
}

export interface DispatchResult {
  outcomes: Partial<Record<Channel, Outcome>>
  /** One line for the job log: booking code and each channel's outcome, never an address */
  summary: string
}

export class MessageRetry extends Error {}

/** A channel whose message reached the guest or was kept back on purpose: no fallback after it */
export const reached = (o: Outcome | undefined) => o === 'sent' || o === 'unclear' || o === 'held' || o === 'sending'

/** Which channels a message tries, in order, for the addresses it has; SMS only if the first two don't reach */
export function channelsFor (to: GuestMessage['to'], whatsappReady = false): Channel[] {
  return [
    ...(to.phone && whatsappReady ? ['whatsapp' as const] : []),
    ...(to.email ? ['email' as const] : []),
    ...(to.phone ? ['sms' as const] : [])
  ]
}

/** WhatsApp needs Meta's number (#29) and approved templates (#43); until then it has no sender */
export const whatsappReady = () => false

/** The audit log's status for each outcome: a held message is not a sent one (D88) */
const AUDIT_STATUS: Record<Outcome, 'success' | 'failure' | 'pending' | 'held'> = {
  sent: 'success', unclear: 'success', held: 'held', sending: 'pending', no_address: 'failure', not_configured: 'failure', failed: 'failure', skipped: 'failure'
}

async function audit (m: GuestMessage, channel: Channel, outcome: Outcome, error?: string | null) {
  await logAuditEvent({
    category: 'messages',
    action: m.kind,
    targetType: 'booking',
    targetId: m.booking.id,
    status: AUDIT_STATUS[outcome],
    details: JSON.stringify({ code: m.booking.code, channel, outcome, ...(error ? { error: safeSubject(error) } : {}) })
  })
}

async function sendEmail (m: GuestMessage, to: string): Promise<{ outcome: Outcome, providerId?: string | null, error?: string }> {
  const c = m.content.email()
  if ('missing' in c) return { outcome: 'not_configured', error: `Not set: ${c.missing.join(', ')}` }
  // Resend drops a repeat of the same key, as a last guard behind the claim
  const res = await resendInstance.emails.send({ from: c.from, to, subject: c.subject, text: c.text }, { idempotencyKey: c.idempotencyKey })
  if (res.error) {
    if ((res.error as { name?: string }).name === 'missing_api_key') return { outcome: 'not_configured', error: 'NUXT_RESEND_API_KEY not set' }
    // The provider's words, without any address or number it might echo back
    return { outcome: 'failed', error: safeSubject(String(res.error.message)) }
  }
  if (res.data?.id === 'outbox') return { outcome: 'held', error: 'Held by the outbox: NUXT_MESSAGES_LIVE is off' }
  return { outcome: 'sent', providerId: res.data?.id ?? null }
}

async function sendText (m: GuestMessage, to: string): Promise<{ outcome: Outcome, providerId?: string | null, error?: string }> {
  const c = m.content.sms()
  if ('missing' in c) return { outcome: 'not_configured', error: `Not set: ${c.missing.join(', ')}` }
  const r = await sendSms(to, c.text, c.label)
  return { outcome: r.status, providerId: r.id, error: r.error }
}

/** One channel: claim, send, record, audit */
async function attempt (m: GuestMessage, channel: 'email' | 'sms'): Promise<Outcome> {
  const claim = await m.ledger.claim(channel)
  if (!claim.claimed) return claim.status as Outcome
  let r: { outcome: Outcome, providerId?: string | null, error?: string }
  try {
    r = channel === 'email' ? await sendEmail(m, m.to.email!) : await sendText(m, m.to.phone!)
  }
  catch (err) {
    // A thrown send may have reached the provider: count it as unclear, never resent
    r = { outcome: 'unclear', error: `${safeSubject((err as Error).message)}; not resent in case it went` }
  }
  const at = r.outcome === 'sent' || r.outcome === 'unclear' ? new Date() : null
  const stored = r.outcome === 'unclear' ? 'sent' : r.outcome as 'sent' | 'held' | 'no_address' | 'not_configured' | 'failed'
  await m.ledger.mark(channel, stored, { providerId: r.providerId ?? null, error: r.error ?? null, sentAt: at })
  await audit(m, channel, r.outcome, r.error)
  return r.outcome
}

/**
 * Sends one guest message on the channels it should go by (see the top of
 * this file). Throws `MessageRetry` when a channel clearly refused, after the
 * fallback has gone, so the job retries only what failed.
 */
export async function notifyGuest (m: GuestMessage, opts: { whatsappReady?: boolean } = {}): Promise<DispatchResult> {
  const outcomes: DispatchResult['outcomes'] = {}
  const plan = channelsFor(m.to, opts.whatsappReady ?? whatsappReady())

  if (!plan.length) {
    // Neither an email nor a phone: recorded once on the email line so the booking shows why
    const claim = await m.ledger.claim('email')
    if (claim.claimed) {
      await m.ledger.mark('email', 'no_address', { error: 'The payer gave no email or phone' })
      await audit(m, 'email', 'no_address', 'The payer gave no email or phone')
      outcomes.email = 'no_address'
    }
    else outcomes.email = claim.status as Outcome
  }
  // WhatsApp's sender comes with #43; until then a phone falls through to SMS
  if (m.to.phone && !plan.includes('whatsapp')) outcomes.whatsapp = 'skipped'
  if (plan.includes('email')) outcomes.email = await attempt(m, 'email')
  if (plan.includes('sms') && !reached(outcomes.whatsapp) && !reached(outcomes.email)) outcomes.sms = await attempt(m, 'sms')

  const summary = `${m.kind} for ${m.booking.code}: ${Object.entries(outcomes).map(([c, o]) => `${c} ${o}`).join(', ')}`
  if (Object.values(outcomes).includes('failed')) throw new MessageRetry(`${summary}; retrying what failed`)
  return { outcomes, summary }
}
