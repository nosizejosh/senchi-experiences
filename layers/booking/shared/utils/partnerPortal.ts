/**
 * What a partner sees of their own stops (#64, D168, D169). Pure and
 * unit-tested (tests/unit/booking/partner-portal.test.ts). A partner sees
 * the day, time, units, what they're paid and the booking code: never the
 * guest's name or contact, the guest price or our margin.
 */
import { lineNetPesewas } from './payouts'
import { cedis, ghanaDate, ghs } from './receipt'
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'
import { brandLead, brandSignOff } from '../../../themes/shared/utils/siteBrand'

/** Why a partner said no (D168). Kept for 82Brands; the guest isn't told */
export const PARTNER_REASONS = {
  full: 'We\'re full that day',
  closed: 'We\'re closed that day',
  too_many: 'Too many people',
  other: 'Something else'
} as const
export type PartnerReason = keyof typeof PARTNER_REASONS
export const isPartnerReason = (r: unknown): r is PartnerReason => typeof r === 'string' && r in PARTNER_REASONS

/** What the partner is paid for a stop: units × their copied rate (D124), or the total copied when a stay's nights have different rates (#209); null while there's no rate or no count yet */
export function toPartnerPesewas(units: number | null, unitNetPesewas: number | null, netPesewas: number | null = null): number | null {
  return units == null ? null : lineNetPesewas({ units, unitNetPesewas, netPesewas })
}

export type PartnerTripState = 'to_answer' | 'booked' | 'said_yes' | 'guest_cancelled' | 'said_no' | 'timed_out' | 'cancelled'

/** Booking statuses where the guest has paid and the trip stands */
const STANDING = new Set(['confirmed', 'balance_due', 'paid', 'completed'])

/**
 * Where one of the partner's stops stands, or null when it isn't theirs to
 * see yet: a booking still awaiting payment, a quote, or a hold that ran out
 * (D80: partners are only asked about real bookings).
 */
export function partnerTripState(l: { status: string, asked: boolean, declineReason: string | null }, b: { status: string, cancelReason: string | null }): PartnerTripState | null {
  // A stop nobody asked about is booked, whatever its line says once the booking is paid; only an asked one can be a yes
  const standing = (): PartnerTripState | null => l.status === 'accepted' ? (l.asked ? 'said_yes' : 'booked') : ['held', 'quoted'].includes(l.status) ? 'booked' : null
  if (b.status === 'awaiting_partner') return l.status === 'requested' ? 'to_answer' : standing()
  if (STANDING.has(b.status)) return standing()
  if (b.status === 'cancelled' || b.status === 'refunded') {
    if (l.status === 'declined') return l.declineReason === 'timeout' ? 'timed_out' : 'said_no'
    if (b.cancelReason === 'guest') return 'guest_cancelled'
    if (b.cancelReason === 'partner_declined' || b.cancelReason === 'partner_timeout') return 'cancelled'
    // Cancelled by staff for another reason after it was paid
    return b.cancelReason ? 'cancelled' : null
  }
  return null
}

export const TRIP_STATE_LABEL: Record<PartnerTripState, string> = {
  to_answer: 'To answer',
  booked: 'Booked',
  said_yes: 'You said yes',
  guest_cancelled: 'The guest cancelled',
  said_no: 'You said no',
  timed_out: 'No answer in time',
  cancelled: 'Cancelled'
}

/** "Sat 18 Jan" */
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function shortDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`)
  return `${DAYS[d.getUTCDay()]} ${ghanaDate(date).replace(/ \d{4}$/, '')}`
}

/**
 * "6 people", "1 car": the line's unit label, which the quote engine writes
 * with its number ("6 people", plural() in quote.ts); a label without one
 * gets the units in front, and no units means the host is still to confirm them
 */
export function unitsText(units: number | null, unitLabel: string | null): string {
  const label = (unitLabel ?? '').trim()
  if (/^\d/.test(label)) return label
  if (units == null) return label ? `${label} to confirm` : 'numbers to confirm'
  return label ? `${units} ${label}` : `${units}`
}

/** "14:30 today", "10:00 tomorrow", or "10:00 on Sat 18 Jan", in Ghana (GMT all year) */
export function answerBy(due: Date | string, now: Date = new Date()): string {
  const d = new Date(due)
  const hhmm = d.toISOString().slice(11, 16)
  const day = d.toISOString().slice(0, 10)
  const today = now.toISOString().slice(0, 10)
  const tomorrow = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10)
  if (day === today) return `${hhmm} today`
  if (day === tomorrow) return `${hhmm} tomorrow`
  return `${hhmm} on ${shortDay(day)}`
}

export interface AskNotice {
  partnerName: string
  code: string
  label: string
  onDate: string
  startTime: string
  units: number | null
  unitLabel: string | null
  toPartnerPesewas: number | null
  dueAt: Date | string
  link: string
  brand: BrandNames
  /** Booked from a surprise plan (#134, D180) */
  surprise?: boolean
}

/** What a partner is told about a surprise booking (D180): the guest of honour isn't named anywhere */
export const SURPRISE_PARTNER_NOTE = 'It\'s a SURPRISE: don\'t contact the person it\'s for. Reply only through us.'

/**
 * The partner's notice of a new ask (D168): an email and a short SMS. Booking
 * code, stop, day, units, what they're paid, the deadline and the link. No
 * guest details. A surprise booking says so first (D180).
 */
export function askNotice(a: AskNotice, now: Date = new Date()): { subject: string, text: string, sms: string } {
  const when = `${shortDay(a.onDate)}${a.startTime ? `, ${a.startTime}` : ''}`
  const what = `${a.label}, ${when}, ${unitsText(a.units, a.unitLabel)}`
  const by = answerBy(a.dueAt, now)
  return {
    subject: `${a.surprise ? 'Surprise · ' : ''}Please answer by ${by}: ${a.label}, ${when} (${a.code})`,
    text: [
      ...(a.surprise ? [SURPRISE_PARTNER_NOTE, ''] : []),
      `A guest has paid for ${what}.`,
      a.toPartnerPesewas != null ? `You're paid ${cedis(a.toPartnerPesewas)}.` : 'Your rate for this is still to be confirmed with 82Brands.',
      '',
      `Please say yes or no by ${by} (Ghana time): ${a.link}`,
      '',
      'No answer by then counts as no: the guest\'s booking is cancelled and refunded.',
      '',
      `Booking ${a.code}, for ${a.partnerName}.`,
      brandSignOff(a.brand)
    ].join('\n'),
    sms: `${brandLead(a.brand)}: please answer by ${by}.${a.surprise ? ' SURPRISE: don\'t contact the person it\'s for.' : ''} ${what}${a.toPartnerPesewas != null ? `, ${ghs(a.toPartnerPesewas)} to you` : ''}. ${a.code}. ${a.link}`
  }
}
