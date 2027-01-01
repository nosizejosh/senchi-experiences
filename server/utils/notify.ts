import { trace } from '../../layers/activity/server/utils/trace'
import { resendInstance } from './drivers'
import { auditMessage, markCovered, sendTemplate, type LogTarget } from './messageLog'
import { safeSubject } from './outbox'
import { sendSms } from './sms'
import { whatsappOn, type WhatsAppTemplate } from './whatsapp'

/**
 * One dispatcher for every message to a guest (#401, D148, TRD T8).
 *
 * The channels, in order:
 * 1. **WhatsApp** to the phone, an approved template (#43, D299). Skipped
 *    while `NUXT_WHATSAPP_*` is off, for a kind with no template, and for a
 *    number that replied STOP. Its ledger is `message_log`; the caller's may note that it went (`noteWhatsApp()`).
 * 2. **SMS** to the phone when WhatsApp was skipped or refused (D102). When
 *    Meta says only later that it wasn't delivered, the webhook's job sends
 *    the same text (`coverBySms()`).
 * 3. **Email** to the address, as the copy, whatever the phone got.
 *
 * Each message goes once per channel: the caller's ledger claims a channel
 * before sending (a repeat finds it sent, held or being sent and stays out).
 * Everything passes the outbox (D88) through `resendInstance` and `sendSms()`;
 * a held message is final and counts as reached, so staging never falls
 * through from a held WhatsApp to a text. Each attempt writes one audit row (category
 * `messages`) with the channel and status, never an address or the text.
 *
 * A clear refusal on any channel is marked `failed` and, after the other
 * channels have had their turn, thrown as `MessageRetry` so the caller's
 * job tries again; a retry sends only the channels that failed. A channel
 * another job is sending (or a crash left `sending`) also ends in
 * `MessageRetry`, so the job looks again and reclaims it after 10 minutes. A
 * WhatsApp refusal that a text then covered is never retried: the guest
 * would get the message twice on one phone. One that nothing covered is
 * retried only if Meta says to wait (a rate limit).
 */

export type Channel = 'whatsapp' | 'email' | 'sms'

/**
 * What happened on one channel. `unclear`: the provider may have sent it, so
 * it counts as sent and is never resent (stored as sent with the reason).
 * `sending`: another job has it. `skipped`: WhatsApp is off, has no template for this, or was stopped.
 */
export type Outcome = 'sent' | 'unclear' | 'held' | 'sending' | 'no_address' | 'not_configured' | 'failed' | 'skipped'

/** A message's text per channel; `missing` names the settings a channel can't go without */
export type EmailContent = { subject: string, text: string, from: string, idempotencyKey: string } | { missing: string[] }
export type SmsContent = { text: string, label: string } | { missing: string[] }
/** WhatsApp's approved template for this message, or null when there is none */
export type WhatsAppContentFor = () => WhatsAppTemplate | null
export interface Content { email: () => EmailContent, sms: () => SmsContent, whatsapp?: WhatsAppContentFor }

/** Where one message is recorded, once per channel (the receipt table for receipts) */
export interface Ledger {
  /** Takes the channel for this send; otherwise the status it already has */
  claim (channel: Exclude<Channel, 'whatsapp'>): Promise<{ claimed: true } | { claimed: false, status: string }>
  /** Records the outcome on a claimed channel; `unclear` is stored as sent with its reason */
  mark (channel: Exclude<Channel, 'whatsapp'>, status: 'sent' | 'held' | 'no_address' | 'not_configured' | 'failed', extra?: { providerId?: string | null, error?: string | null, sentAt?: Date | null }): Promise<void>
  /**
   * WhatsApp has the message (or the outbox kept it back), so nothing is left
   * to do on the phone (#817, D349). For a caller whose job finds its work by
   * what its own ledger is missing: WhatsApp's row is in `message_log`, which
   * that job doesn't read. It takes the place of a text refused earlier, which
   * isn't tried again. Noted last, once the other channels have had their turn,
   * so a crash in between never hides an email still to send.
   */
  noteWhatsApp? (status: 'sent' | 'held'): Promise<void>
}

/** The guest kinds: those SMS and email always carried, then the ones that came with WhatsApp (D300) */
export type GuestMessageKind = 'payment_receipt' | 'refund_receipt' | 'weather_alert' | 'split_reminder' | 'weather_move_answer' | 'weather_change'
  | 'occasion_open' | 'guide_open' | 'booking_received' | 'booking_confirmed' | 'booking_cancelled' | 'balance_due' | 'trip_reminder' | 'trip_today' | 'review_request' | 'around_ask' | 'around_yes'
  | 'plan_asked' | 'plan_let_in' | 'plan_not_this_time' | 'plan_opened' | 'driver_details' | 'trip_news' | 'hunt_ticket'

export interface GuestMessage {
  kind: GuestMessageKind
  /** What it is about, unique for its kind (a payment's id), so WhatsApp gets it once */
  subject: string
  /** The booking's id and code (for logs and the audit row) and its contact, which is the organiser's; a null id and no code for a message about none (#715) */
  booking: { id: string | null, code: string, contactEmail: string | null, contactPhone: string | null }
  /** Who it is for: the organiser (payer 1) is reached on the booking's contact, any other payer on their own */
  payer: { isOrganiser: boolean, email: string | null, phone: string | null }
  content: Content
  ledger: Ledger
}

/** Where a payer is reached: the organiser on the booking's contact, any other payer on their own details */
export function payerContact (booking: GuestMessage['booking'], payer: GuestMessage['payer']) {
  return {
    email: (payer.isOrganiser ? booking.contactEmail : payer.email) || null,
    phone: (payer.isOrganiser ? booking.contactPhone : payer.phone) || null
  }
}

export interface DispatchResult {
  outcomes: Partial<Record<Channel, Outcome>>
  /** One line for the job log: booking code and each channel's outcome, never an address */
  summary: string
}

/** What the job should try again, with what became of each channel, for a caller that has no job to try it (#928) */
export class MessageRetry extends Error {
  constructor (message: string, readonly outcomes: DispatchResult['outcomes'] = {}) { super(message) }
}

/** A channel whose message reached the guest or was kept back on purpose (held is final, D88): no fallback after it */
export const reached = (o: Outcome | undefined) => o === 'sent' || o === 'unclear' || o === 'held' || o === 'sending'

/**
 * Which channels a message tries, in order, for the addresses it has:
 * WhatsApp only while it is on, with SMS sent only when it didn't reach.
 */
export function channelsFor (to: { email: string | null, phone: string | null }, whatsapp = false): Channel[] {
  return [
    ...(to.phone && whatsapp ? ['whatsapp' as const] : []),
    ...(to.phone ? ['sms' as const] : []),
    ...(to.email ? ['email' as const] : [])
  ]
}

/** The audit log's status for each outcome: a held message is not a sent one (D88) */
const AUDIT_STATUS: Record<Outcome, 'success' | 'failure' | 'pending' | 'held'> = {
  sent: 'success', unclear: 'success', held: 'held', sending: 'pending', no_address: 'failure', not_configured: 'failure', failed: 'failure', skipped: 'failure'
}

async function audit (m: GuestMessage, channel: Channel, outcome: Outcome, error?: string | null) {
  await trace({
    action: m.kind,
    subject: { type: m.booking.id ? 'booking' : 'message', id: m.booking.id ?? m.subject },
    outcome: AUDIT_STATUS[outcome],
    facts: { ...(m.booking.code ? { code: m.booking.code } : {}), channel, outcome, ...(error ? { error: safeSubject(error) } : {}) },
    kind: 'message'
  })
}

async function sendEmail (c: EmailContent, to: string): Promise<{ outcome: Outcome, providerId?: string | null, error?: string }> {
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

async function sendText (c: SmsContent, to: string): Promise<{ outcome: Outcome, providerId?: string | null, error?: string }> {
  if ('missing' in c) return { outcome: 'not_configured', error: `Not set: ${c.missing.join(', ')}` }
  const r = await sendSms(to, c.text, c.label)
  return { outcome: r.status, providerId: r.id, error: r.error }
}

/** One channel: claim, send, record, audit */
async function attempt (m: GuestMessage, to: ReturnType<typeof payerContact>, channel: 'email' | 'sms'): Promise<Outcome> {
  const claim = await m.ledger.claim(channel)
  if (!claim.claimed) return claim.status as Outcome
  let r: { outcome: Outcome, providerId?: string | null, error?: string }
  // Building the text is ours: if it throws, nothing went out, so it is failed and retried
  let content: EmailContent | SmsContent
  try {
    content = channel === 'email' ? m.content.email() : m.content.sms()
  }
  catch (err) {
    r = { outcome: 'failed', error: `Could not write the message: ${safeSubject((err as Error).message)}` }
    await m.ledger.mark(channel, 'failed', { error: r.error })
    await audit(m, channel, r.outcome, r.error)
    return r.outcome
  }
  try {
    r = channel === 'email' ? await sendEmail(content as EmailContent, to.email!) : await sendText(content as SmsContent, to.phone!)
  }
  catch (err) {
    const why = safeSubject((err as Error).message)
    // An email is retried: Resend's idempotency key drops a repeat if the first one got there (D101).
    // A text that may have gone is never resent: a second one is worse than a missing one (D102)
    r = channel === 'email' ? { outcome: 'failed', error: why } : { outcome: 'unclear', error: `${why}; not resent in case it went` }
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
 * others have gone, so the job retries only what failed.
 */
export async function notifyGuest (m: GuestMessage): Promise<DispatchResult> {
  const outcomes: DispatchResult['outcomes'] = {}
  const to = payerContact(m.booking, m.payer)
  const plan = channelsFor(to, whatsappOn())
  const target: LogTarget = { bookingId: m.booking.id, code: m.booking.code, audience: m.booking.id ? 'guest' : null, kind: m.kind, subject: m.subject }
  let waitForMeta = false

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
  if (to.phone) outcomes.whatsapp = 'skipped'
  if (plan.includes('whatsapp')) {
    let r: Awaited<ReturnType<typeof sendTemplate>>
    try {
      // The text's words go with it, for if Meta says later that it wasn't delivered
      const text = m.content.sms()
      r = await sendTemplate(target, to.phone!, m.content.whatsapp?.() ?? null, 'text' in text ? text.text : null)
    }
    catch (err) {
      // Our own trouble (the words, the database): the text goes instead, as before WhatsApp
      const why = `Could not send by WhatsApp: ${safeSubject((err as Error).message)}`
      r = { outcome: 'failed', retry: false, error: why }
      await auditMessage(target, 'whatsapp', 'failed', why)
    }
    outcomes.whatsapp = r.outcome
    waitForMeta = r.outcome === 'failed' && r.retry
  }
  if (plan.includes('sms') && !reached(outcomes.whatsapp)) {
    // Marked before the text goes, so a crash in between can't bring a second message on WhatsApp
    if (outcomes.whatsapp === 'failed') await markCovered(target, 'sending')
    outcomes.sms = await attempt(m, to, 'sms')
    // Also when WhatsApp was off or stopped this time: one it was told to send later must not follow the text (#831)
    if (outcomes.whatsapp === 'failed' || reached(outcomes.sms)) await markCovered(target, reached(outcomes.sms) ? outcomes.sms : null)
  }
  if (plan.includes('email')) outcomes.email = await attempt(m, to, 'email')
  // Not while another job is sending it: that one may have crashed, so a phone with nothing else to go by is looked at again
  if (reached(outcomes.whatsapp) && outcomes.whatsapp !== 'sending') await m.ledger.noteWhatsApp?.(outcomes.whatsapp === 'held' ? 'held' : 'sent')

  const summary = `${m.kind}${m.booking.code ? ` for ${m.booking.code}` : ''}: ${Object.entries(outcomes).map(([c, o]) => `${c} ${o}`).join(', ')}`
  // A refusal on WhatsApp is only worth another try when Meta said to wait and no text covered it
  const failed = (['sms', 'email'] as const).some(c => outcomes[c] === 'failed') || (waitForMeta && !reached(outcomes.sms))
  if (failed) throw new MessageRetry(`${summary}; retrying what failed`, outcomes)
  // Another job has a channel, or one crashed holding it: come back, so a crash is reclaimed after 10 minutes
  if (Object.values(outcomes).includes('sending')) throw new MessageRetry(`${summary}; another job has it, looking again later`, outcomes)
  return { outcomes, summary }
}
