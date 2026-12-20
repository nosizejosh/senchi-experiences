/**
 * Booking holds, quotes and how far ahead, as settings (#657, D267, D270):
 * System → Bookings. Each default is the number the code had, so nothing
 * changes until a sys-admin changes it. Applied forward only: a booking's
 * hold keeps the time it was given (`hold_expires_at`), and its status was
 * set when it was made. The words guests and agents read (the terms, the
 * Book sheet, the MCP tools, the public API's description) say these values.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { termsVersionFor } from '../../../themes/shared/utils/wording'
import { PARTNER_ANSWER_DEFAULTS, type PartnerAnswerRules } from './partnerAnswerRules'
import { LAUNCH_TERMS, type RefundTier } from '../../../catalogue/shared/utils/cancellation'

export interface BookingRules {
  [k: string]: number | string
  /** Minutes a booking's places are held while the guest pays (TRD) */
  holdMinutes: number
  /** Bookings one phone or email may have waiting to be paid on one stop (#496, D230) */
  holdsPerContact: number
  /** A group larger than this asks the host for a quote instead of booking (D5, D81) */
  quoteAboveGuests: number
  /** Days ahead a booking, plan or availability can be asked for (D39) */
  horizonDays: number
  /** Days ahead each product's departures (slots) are made (#34) */
  slotDays: number
  /** Days ahead an experience page lists its closed dates and changes (#179) */
  listDays: number
  /** Hours before an unanswered quote request shows as late on the host's Today (PRD) */
  quoteLateHours: number
  /** Days before its due date a balance shows on the host's Today */
  balanceAheadDays: number
}

/** Today's values: the numbers the code had (kept apart from the group so the guest pages carry only these) */
export const BOOKING_DEFAULTS: BookingRules = { holdMinutes: 15, holdsPerContact: 3, quoteAboveGuests: 10, horizonDays: 548, slotDays: 120, listDays: 90, quoteLateHours: 24, balanceAheadDays: 7 }

export const BOOKING_RULES: RuleGroup<BookingRules> = {
  key: 'booking',
  title: 'Bookings and holds',
  intro: 'How long places are held while a guest pays, who books straight away and who asks for a quote, and how far ahead people can book. A booking keeps the hold it was given; new bookings follow these. The booking terms, the Book screen and what AI assistants read say these numbers, and a new hold time is a new version of the terms.',
  fields: [
    { key: 'holdMinutes', kind: 'number', label: 'Places held while the guest pays', help: 'Paystack\'s checkout must fit inside it, and no longer than a checkout link is reused (30 minutes), so a guest is never sent a second one for the same places. The booking terms quote it.', unit: 'minutes', min: 10, max: 30 },
    { key: 'holdsPerContact', kind: 'number', label: 'Bookings waiting to be paid per phone or email, on one stop', help: 'Stops a buggy agent or a loop holding every place.', unit: 'count', min: 1, max: 10 },
    { key: 'quoteAboveGuests', kind: 'number', label: 'Groups larger than this ask for a quote', help: 'Nothing is held: the host prices it.', unit: 'count', min: 2, max: 100 },
    { key: 'horizonDays', kind: 'number', label: 'How far ahead people can book', help: 'Plans, quotes, availability and moving a booking\'s day.', unit: 'days', min: 30, max: 730 },
    { key: 'slotDays', kind: 'number', label: 'How far ahead departures are made', help: 'Made each night from each product\'s schedule. A booking further ahead makes its own.', unit: 'days', min: 30, max: 730 },
    { key: 'listDays', kind: 'number', label: 'How far ahead an experience page lists closed dates and changes', unit: 'days', min: 14, max: 365 },
    { key: 'quoteLateHours', kind: 'number', label: 'A quote request shows as late after', help: 'On the host\'s Today, and in the late email.', unit: 'hours', min: 1, max: 168 },
    { key: 'balanceAheadDays', kind: 'number', label: 'Balances show on Today this long before they fall due', unit: 'days', min: 1, max: 30 }
  ],
  defaults: BOOKING_DEFAULTS,
  // Departures or closed dates further ahead than anyone can book are of no use to anyone
  cross: s => s.slotDays > s.horizonDays
    ? 'Departures can\'t be made further ahead than people can book.'
    : s.listDays > s.horizonDays ? 'An experience page can\'t list closed dates further ahead than people can book.' : null
}

/** The last day that can be booked or planned, YYYY-MM-DD (Ghana is UTC all year) */
export const latestBookable = (r: Pick<BookingRules, 'horizonDays'>, now = new Date()) => new Date(now.getTime() + r.horizonDays * 86_400_000).toISOString().slice(0, 10)

/** "18 months" for 548 days, "2 months" for 77, "45 days" under two months: how far ahead, in words a guest reads, rounded down */
export function aheadWords(days: number): string {
  // Rounded down: at most a day short of the months it says (the 0.03 lets 365, 548 and 730 days read 12, 18 and 24 months)
  const months = Math.floor(days / (365.25 / 12) + 0.03)
  return months < 2 ? `${days} days` : `${months} months`
}

/**
 * The numbers guests and agents read (public: no other setting goes out),
 * with the terms version they make. `partnerAnswer` is the platform's window
 * (#658), which the terms quote; a host's own is on each ask's deadline.
 */
export interface BookingWords { holdMinutes: number, holdsPerContact: number, quoteAboveGuests: number, horizonDays: number, listDays: number, partnerAnswer: PartnerAnswerRules, /** The launch cancellation terms now (#659) */ launchTerms: RefundTier[], termsVersion: string }

/** The numbers /terms quotes: a new one is new words, so a new version of the terms (#439, D133). A setting /terms starts quoting must be added here */
const termsQuoted = (r: Pick<BookingRules, 'holdMinutes'>, p: PartnerAnswerRules, launch: RefundTier[]) => ({
  holdMinutes: r.holdMinutes,
  ...Object.fromEntries(Object.entries(p).map(([k, v]) => [`partner.${k}`, v])),
  launch: launch.map(t => `${t.minDaysBefore}:${t.refundPercent}`).join(',')
})

/** The booking terms' version under these rules: the words' own version while they say today's defaults */
export const bookingTermsVersion = (r: Pick<BookingRules, 'holdMinutes'>, p: PartnerAnswerRules = PARTNER_ANSWER_DEFAULTS, launch: RefundTier[] = LAUNCH_TERMS) => termsVersionFor(termsQuoted(r, p, launch), termsQuoted(BOOKING_DEFAULTS, PARTNER_ANSWER_DEFAULTS, LAUNCH_TERMS))

export const bookingWords = (r: BookingRules, p: PartnerAnswerRules = PARTNER_ANSWER_DEFAULTS, launch: RefundTier[] = LAUNCH_TERMS): BookingWords => ({ holdMinutes: r.holdMinutes, holdsPerContact: r.holdsPerContact, quoteAboveGuests: r.quoteAboveGuests, horizonDays: r.horizonDays, listDays: r.listDays, partnerAnswer: { ...p }, launchTerms: launch.map(t => ({ ...t })), termsVersion: bookingTermsVersion(r, p, launch) })
export const DEFAULT_BOOKING_WORDS = bookingWords(BOOKING_DEFAULTS)
