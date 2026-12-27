import type { ActivityActorKind, ActivityKind, ActivityOutcome } from './activity'

/** The event log in staff's words (#990, D402): what the booking's history and the Activity pages say */

export interface TimelineKeys { payment: string | null, notice: string | null, job: string | null, run: string | null, request: string | null }
export interface TimelineEntry {
  at: string
  kind: ActivityKind | 'note'
  action: string
  outcome: ActivityOutcome
  by: string | null
  details: Record<string, unknown> | null
  change: Array<{ field: string, before?: string | number | boolean | null, after?: string | number | boolean | null, kept?: false }> | null
  /** A note staff wrote; never in the log itself */
  note: string | null
  /** Null on what was written before the log began */
  keys: TimelineKeys | null
}

export const ACTIVITY_KIND_WORDS: Record<ActivityKind | 'note', { label: string, icon: string }> = {
  booking: { label: 'Booking', icon: 'i-lucide-calendar' },
  money: { label: 'Money', icon: 'i-lucide-banknote' },
  partner: { label: 'Partners', icon: 'i-lucide-store' },
  message: { label: 'Messages', icon: 'i-lucide-message-square' },
  product: { label: 'Products', icon: 'i-lucide-package' },
  settings: { label: 'Settings', icon: 'i-lucide-settings' },
  team: { label: 'Team', icon: 'i-lucide-users' },
  access: { label: 'Who looked', icon: 'i-lucide-eye' },
  system: { label: 'The site', icon: 'i-lucide-server' },
  note: { label: 'Notes', icon: 'i-lucide-sticky-note' }
}

const ACTION: Record<string, string> = {
  'booking.submitted': 'Booked', 'booking.quoted': 'Quote saved', 'booking.requoted': 'Quote changed', 'booking.price_adjusted': 'Price changed', 'booking.stop_added': 'Stop added', 'booking.stop_removed': 'Stop taken off', 'booking.date_changed': 'Date changed', 'booking.message_sent': 'Sent to the guest', 'booking.refund_override': 'Terms set aside', 'payment.checkout_started': 'Checkout opened',
  'booking.move_asked': 'Guest asked to move a stop (weather)', 'booking.move_accepted': 'Weather move: yes', 'booking.move_declined': 'Weather move: no', 'booking.weather_kept': 'Guest kept the time (weather)', 'partner.move_told': 'Told about a weather move',
  'booking.weather_change_asked': 'Guest asked for a weather change', 'booking.weather_change_accepted': 'Weather change: a yes', 'booking.weather_change_declined': 'Weather change: a no', 'booking.weather_change_ended': 'Weather change ended', 'partner.change_told': 'Told about a weather change', 'payment.weather_change_refund': 'Weather change refund sent', 'payment.weather_change_late_refund': 'Late weather change payment sent back',
  'booking.confirmed': 'Confirmed', 'booking.paid': 'Paid in full', 'booking.expired': 'Let go', 'booking.cancelled': 'Cancelled',
  'booking.company_set': 'Company named', 'booking.company_removed': 'Company taken off', 'invoice.issued': 'Invoice issued', 'invoice.voided': 'Invoice voided', 'booking.on_credit': 'On credit', 'booking.transfer_recorded': 'Bank transfer recorded', 'booking.transfer_reversed': 'Bank transfer reversed', 'booking.transfer_paid_back': 'Bank transfer paid back', 'invoice.sent': 'Invoice emailed', 'invoice.reminded': 'Reminder to the company',
  'booking.terms_accepted': 'Terms agreed', 'partner.ask_told': 'Partner asked', 'booking.line_accepted': 'Partner said yes', 'booking.line_declined': 'Partner said no',
  'booking.line_timed_out': 'Partner didn\'t answer in time', 'booking.payment_refunded': 'Payment going back', 'payment.received': 'Payment received', 'payment.refund_requested': 'Refund asked',
  'payment.refund_not_started': 'Refund didn\'t start', 'payment.refund_unclear': 'Refund asked, no clear answer from Paystack: being checked', 'payment.refund_found': 'Refund found at Paystack', 'payment.mismatch': 'Payment didn\'t match',
  'payment.refund_processed': 'Refund paid out', 'payment.refund_failed': 'Refund failed', 'payment.notice_mismatch': 'Paystack notice didn\'t match', 'refund_requested': 'Refund asked',
  'payment.attention_resolved': 'Money problem sorted', 'payment.reconciliation_problems': 'Daily check found a problem', 'payment.reconciliation_failed': 'Daily check failed',
  'booking.split': 'Bill split', 'booking.share_covered': 'A share covered', 'booking.share_dropped': 'Someone dropped out', 'booking.split_refunded': 'Shares sent back', 'booking.payers_reminded': 'Payers reminded',
  'booking.in_stay_on_credit': 'Order put on credit', 'booking.in_stay_refused': 'Order refused', 'booking.in_stay_cancelled': 'Order cancelled', 'booking.in_stay_moved': 'Order moved', 'partner.in_stay_told': 'Partner told of an order', 'partner.in_stay_moved': 'Partner told an order moved', 'partner.in_stay_off': 'Partner told an order is off', 'in_stay_order_late': 'Host reminded of an order', 'push_in_stay_order': 'Host told of an order', 'push_in_stay_change': 'Host told of a change to an order',
  'gift_card.spent': 'Gift card spent', 'referral.code_issued': 'Referral code made', 'referral.rewarded': 'Referrer rewarded', 'referral.not_rewarded': 'No referral reward', 'affiliate.earned': 'Affiliate share', 'rating.given': 'Rated by the guest',
  // Messages, by their own names (docs/code/58-whatsapp.md); push reminders to a guest's phone
  'booking_details': 'Booking sent to the guest', 'quote_ready': 'Quote sent to the guest', 'payment_receipt': 'Receipt for a payment', 'refund_receipt': 'Receipt for a refund', 'split_reminder': 'Reminder of a share to pay', 'weather_update': 'Weather news to the guest', 'weather_alert': 'Weather warning to the guest', 'weather_move_answer': 'Answer to a weather move sent',
  'booking_received': 'Guest told we have the booking', 'booking_confirmed': 'Guest told it is confirmed', 'booking_cancelled': 'Guest told it is cancelled', 'balance_due': 'Reminder of the balance', 'trip_reminder': 'Reminder of the trip', 'trip_today': 'Message on the morning', 'review_request': 'Asked how it was',
  'partner_ask': 'Partner asked by message', 'partner_booking': 'Partner told of the booking', 'partner_reconfirm': 'Partner reminded', 'partner_cancelled': 'Partner told it is cancelled', 'partner_move': 'Partner asked about a weather move', 'partner_change': 'Partner asked about a weather change', 'push_trip': 'Reminder of the trip, on their phone', 'push_balance': 'Reminder of the balance, on their phone',
  'note': 'Note'
}

/**
 * An action in words. `booking.<status>`, which the booking server writes on
 * a change of status, reads "Now: …"; one with no words of its own reads as
 * its last part, so a new action is never an empty line.
 */
export function activityWords(action: string, statusWords: Record<string, { label: string }> = {}): string {
  const known = ACTION[action]
  if (known) return known
  const status = action.startsWith('booking.') ? statusWords[action.slice(8)] : undefined
  if (status) return `Now: ${status.label}`
  const last = (action.split('.').pop() ?? action).replace(/[_-]+/g, ' ').trim()
  return last.charAt(0).toUpperCase() + last.slice(1)
}

/** Detail keys in words; flags and internal fields left out */
const DETAIL_KEY: Record<string, string | null> = { invoice: 'invoice', company: 'company', kind: 'what', channel: 'by', result: 'result', outcome: null, totalFromPesewas: 'total was', totalToPesewas: 'total now', daysBefore: 'days before', termsApply: null, why: 'why', reason: 'why', product: 'stop', validUntil: 'pay by', paystackRefundId: null, via: 'made by', code: null, line: null, item: null, change: null, order: null, group: null, verified: 'Paystack took', notice: 'its notice said', partnersPesewas: 'to partners', amountPesewas: null }
const WHY: Record<string, string> = { guest: 'the guest asked', full_refund: 'full refund', timeout: 'no answer in time', partner_declined: 'partner said no', admin: 'by staff', late_payment: 'paid too late', overpaid: 'paid twice' }

/** An event's details in a line: amounts in cedis, statuses in staff's words. The amount itself stands on its own (`timelineAmount()`) */
export function timelineDetails(d: Record<string, unknown> | null, words: { cedis: (pesewas: number) => string, status: Record<string, { label: string }> }): string {
  if (!d) return ''
  const value = (k: string, v: unknown) => /Pesewas$/.test(k) || ((k === 'verified' || k === 'notice') && typeof v === 'number')
    ? words.cedis(Number(v))
    : ['why', 'reason'].includes(k) && typeof v === 'string'
      ? (WHY[v] ?? v.replace(/_/g, ' '))
      : ['status', 'from', 'to'].includes(k) && typeof v === 'string' && v in words.status ? words.status[v]!.label : /^[a-z_]+$/.test(String(v)) ? String(v).replace(/_/g, ' ') : String(v)
  return Object.entries(d)
    .filter(([k, v]) => v != null && typeof v !== 'object' && typeof v !== 'boolean' && DETAIL_KEY[k] !== null)
    .map(([k, v]) => `${DETAIL_KEY[k] ?? k.replace(/Pesewas$/, '').replace(/([A-Z])/g, ' $1').toLowerCase()}: ${value(k, v)}`)
    .join(' · ')
}

export const timelineAmount = (d: Record<string, unknown> | null): number | null => typeof d?.amountPesewas === 'number' ? d.amountPesewas : null

/** A message's own row in WhatsApp's ledger, and the line that already says it was sent */
const SAID_BY: Record<string, string> = { partner_ask: 'partner.ask_told', partner_move: 'partner.move_told', partner_change: 'partner.change_told', booking_details: 'booking.message_sent', quote_ready: 'booking.message_sent' }
const SAME_TIME_MS = 2 * 60_000

/** One telling, one line: a message's own row goes when the line about it is there */
export function withoutTwice<T extends { at: string, action: string }>(entries: T[]): T[] {
  return entries.filter(e => !SAID_BY[e.action] || !entries.some(o => o.action === SAID_BY[e.action] && Math.abs(Date.parse(o.at) - Date.parse(e.at)) <= SAME_TIME_MS))
}

/** Newest first, under the day they happened by Ghana's clock (GMT all year) */
export function activityByDay<T extends { at: string }>(entries: T[]): Array<{ day: string, entries: T[] }> {
  const days: Array<{ day: string, entries: T[] }> = []
  for (const e of [...entries].reverse()) {
    const day = e.at.slice(0, 10)
    if (days.at(-1)?.day !== day) days.push({ day, entries: [] })
    days.at(-1)!.entries.push(e)
  }
  return days
}

/**
 * Who, as the host's people read it (D402): their own colleagues by name, a
 * partner's people as the partner, 82Brands' staff as 82Brands unless they
 * are in the host's team too, and the guest, never by name.
 */
export function activityWho(a: { kind: ActivityActorKind, name: string | null, ours: boolean, role: string | null, partner: string | null, platform: string | null }): string | null {
  if (a.kind === 'partner') return a.partner ?? 'the partner'
  if (a.kind === 'user') return !a.ours && a.role === 'sys-admin' ? a.platform : a.name
  if (a.kind === 'guest') return 'the guest'
  if (a.kind === 'agent') return 'an AI assistant'
  return null
}
