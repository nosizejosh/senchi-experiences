/**
 * Booking holds and how far ahead, as settings (#657, D267, D270):
 * System → Bookings. Each default is the number the code had, so nothing
 * changes until a sys-admin changes it. Applied forward only: a booking's
 * hold keeps the time it was given (`hold_expires_at`), and its status was
 * set when it was made. The words guests and agents read (the terms, the
 * Book sheet, the MCP tools, the public API's description) say these values.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { termsVersionFor } from '../../../themes/shared/utils/wording'
import { HOST_BOOKING_DEFAULTS, type HostBookingRules } from './hostBookingRules'
import { PARTNER_ANSWER_DEFAULTS, type PartnerAnswerRules } from './partnerAnswerRules'
import { LAUNCH_TERMS, type RefundTier } from '../../../catalogue/shared/utils/cancellation'

export interface BookingRules {
  [k: string]: number | string
  /** Minutes a booking's places are held while the guest pays (TRD) */
  holdMinutes: number
  /** Bookings one phone or email may have waiting to be paid on one stop (#496, D230) */
  holdsPerContact: number
  /** Days ahead a booking, plan or availability can be asked for (D39) */
  horizonDays: number
  /** Days ahead each product's departures (slots) are made (#34) */
  slotDays: number
  /** The first day a stay or a day out can start, counted from today: 0 is today (#858, D350). A product's own notice hours still apply */
  earliestDays: number
  /** The hour bookings for today close, Ghana time (#863, D374): '18' is 18:00; 'none', the default, never. After it the first day is tomorrow */
  sameDayUntil: string
  /** Days ahead an experience page lists its closed dates and changes (#179) */
  listDays: number
  /** The nights "This weekend" and "Next weekend" mean on the Stays door (#827, D353): weekdays in order, "5,6" is Friday and Saturday. A stay's page goes by its own weekend nights */
  weekendNights: string
  /** The nights a "Midweek escape" is (#827, D353) */
  midweekNights: string
  /** How many weekends "Cheapest weekend" compares (#827, D353) */
  cheapestWeeks: number
}

/** Today's values: the numbers the code had (kept apart from the group so the guest pages carry only these) */
export const BOOKING_DEFAULTS: BookingRules = { holdMinutes: 15, holdsPerContact: 3, horizonDays: 548, slotDays: 120, listDays: 90, earliestDays: 0, sameDayUntil: 'none', weekendNights: '5,6', midweekNights: '2,3', cheapestWeeks: 6 }

/** The hours a same-day cut-off can be, on the hour */
const CUT_OFF_HOURS = Array.from({ length: 18 }, (_, i) => i + 6)
const hourWords = (h: number) => `${String(h).padStart(2, '0')}:00`
/** The cut-off's hour, from the setting ('18') or the public words (18); null when there is none */
export const sameDayHour = (v: string | number | null | undefined): number | null => v != null && CUT_OFF_HOURS.includes(Number(v)) ? Number(v) : null

/** "5,6" as weekdays, 0 = Sunday … 6 = Saturday */
export const ruleNights = (v: string) => String(v).split(',').map(Number)

export const BOOKING_RULES: RuleGroup<BookingRules> = {
  key: 'booking',
  title: 'Bookings and holds',
  intro: 'How long places are held while a guest pays, how many bookings one person may keep waiting, and how far ahead people can book. A booking keeps the hold it was given; new bookings follow these. The booking terms, the Book screen and what AI assistants read say these numbers, and a new hold time is a new version of the terms.',
  fields: [
    { key: 'holdMinutes', kind: 'number', label: 'Places held while the guest pays', help: 'Paystack\'s checkout must fit inside it, and no longer than a checkout link is reused (30 minutes), so a guest is never sent a second one for the same places. The booking terms quote it.', unit: 'minutes', min: 10, max: 30 },
    { key: 'holdsPerContact', kind: 'number', label: 'Bookings waiting to be paid per phone or email, on one stop', help: 'Stops a buggy agent or a loop holding every place.', unit: 'count', min: 1, max: 10 },
    { key: 'earliestDays', kind: 'number', label: 'The first day people can book from', help: '0 is today, 1 is tomorrow. The Stays door, a stay\'s booking box and the planner\'s When tiles offer no earlier day. A product that needs notice still hides its departures inside its notice hours.', unit: 'days', min: 0, max: 14 },
    { key: 'sameDayUntil', kind: 'choice', label: 'Same-day bookings close at', help: 'Ghana time. From this hour nobody can book a stay or a day out for today: the first day is tomorrow, on every page and for AI assistants. It does nothing when the first day is already tomorrow or later. Trips already booked, and what a host adds to one, carry on.', options: [
      { value: 'none', label: 'No cut-off' },
      ...CUT_OFF_HOURS.map(h => ({ value: String(h), label: hourWords(h) }))
    ] },
    { key: 'horizonDays', kind: 'number', label: 'How far ahead people can book', help: 'Plans, quotes, availability and moving a booking\'s day.', unit: 'days', min: 30, max: 730 },
    { key: 'slotDays', kind: 'number', label: 'How far ahead departures are made', help: 'Made each night from each product\'s schedule. A booking further ahead makes its own.', unit: 'days', min: 30, max: 730 },
    { key: 'listDays', kind: 'number', label: 'How far ahead an experience page lists closed dates and changes', unit: 'days', min: 14, max: 365 },
    { key: 'weekendNights', kind: 'choice', label: 'The nights a weekend is', help: 'What "This weekend" and "Next weekend" offer on the Stays door: all of these nights, or the last one alone. A stay\'s own page goes by that stay\'s weekend nights, set with its rates in Catalogue.', options: [
      { value: '5,6', label: 'Friday and Saturday' },
      { value: '6', label: 'Saturday' },
      { value: '4,5,6', label: 'Thursday to Saturday' },
      { value: '5,6,0', label: 'Friday to Sunday' },
      { value: '6,0', label: 'Saturday and Sunday' }
    ] },
    { key: 'midweekNights', kind: 'choice', label: 'The nights a midweek escape is', help: 'Offered on the Stays door and on each stay\'s page.', options: [
      { value: '2,3', label: 'Tuesday and Wednesday' },
      { value: '1,2', label: 'Monday and Tuesday' },
      { value: '3,4', label: 'Wednesday and Thursday' },
      { value: '1,2,3', label: 'Monday to Wednesday' }
    ] },
    { key: 'cheapestWeeks', kind: 'number', label: 'Weekends "Cheapest weekend" compares', help: 'From this weekend on. It shows only when they don\'t all cost the same.', unit: 'count', min: 2, max: 12 }
  ],
  defaults: BOOKING_DEFAULTS,
  // Departures or closed dates further ahead than anyone can book are of no use to anyone
  cross: s => s.slotDays > s.horizonDays
    ? 'Departures can\'t be made further ahead than people can book.'
    : s.listDays > s.horizonDays ? 'An experience page can\'t list closed dates further ahead than people can book.'
      : ruleNights(s.midweekNights).some(n => ruleNights(s.weekendNights).includes(n)) ? 'A midweek escape can\'t be on a weekend night.' : null
}

/** What decides the first day: the settings, or the public words made from them */
interface FirstDay { earliestDays?: number, sameDayUntil?: string | number | null }
/** Today was open and its cut-off hour has come (#863, D374). Ghana is UTC all year */
export function sameDayClosed(r: FirstDay, now = new Date()): boolean {
  const hour = sameDayHour(r.sameDayUntil)
  return !r.earliestDays && hour != null && now.getUTCHours() >= hour
}
const firstDays = (r: FirstDay, now: Date) => sameDayClosed(r, now) ? 1 : r.earliestDays ?? 0
/** The first day that can be booked or planned, YYYY-MM-DD: today plus the setting's days (#858, D350), or tomorrow once today has closed (#863) */
export const earliestBookable = (r: FirstDay, now = new Date()) => new Date(now.getTime() + firstDays(r, now) * 86_400_000).toISOString().slice(0, 10)
/** "today", "tomorrow" or "3 days from today": the first day as it is now */
export function earliestWords(r: FirstDay, now = new Date()): string {
  // With why, once the hour has passed (#863): "Bookings start from tomorrow: same-day bookings closed at 18:00."
  if (sameDayClosed(r, now)) return `tomorrow: same-day bookings closed at ${hourWords(sameDayHour(r.sameDayUntil)!)}`
  const d = firstDays(r, now)
  return d === 0 ? 'today' : d === 1 ? 'tomorrow' : `${d} days from today`
}
/** The first day as a rule, for words that are kept (the API's description, the MCP tools): "today (until 18:00, then tomorrow)" */
export function earliestRule(r: FirstDay): string {
  const hour = sameDayHour(r.sameDayUntil)
  return !r.earliestDays && hour != null ? `today (until ${hourWords(hour)}, then tomorrow)` : earliestWords({ earliestDays: r.earliestDays })
}
/** Why a day before the first is refused */
export const tooSoonWords = (r: FirstDay, now = new Date()) => sameDayClosed(r, now)
  ? `Bookings for today closed at ${hourWords(sameDayHour(r.sameDayUntil)!)}. The first day now is tomorrow.`
  : `Bookings start from ${earliestWords(r, now)}.`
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
 * `quoteAboveGuests` is the platform's too (#674): a day's quote says its host's.
 */
export interface BookingWords { holdMinutes: number, holdsPerContact: number, quoteAboveGuests: number, horizonDays: number, listDays: number, /** The first day people can book from, days from today (#858) */ earliestDays: number, /** The hour bookings for today close, Ghana time; null for never (#863) */ sameDayUntil: number | null, /** The Stays door's quick answers (#827, D353), as weekdays: 5 is Friday */ weekendNights: number[], midweekNights: number[], cheapestWeeks: number, partnerAnswer: PartnerAnswerRules, /** The launch cancellation terms now (#659) */ launchTerms: RefundTier[], termsVersion: string }

/** The numbers /terms quotes: a new one is new words, so a new version of the terms (#439, D133). A setting /terms starts quoting must be added here */
const termsQuoted = (r: Pick<BookingRules, 'holdMinutes'>, p: PartnerAnswerRules, launch: RefundTier[]) => ({
  holdMinutes: r.holdMinutes,
  ...Object.fromEntries(Object.entries(p).map(([k, v]) => [`partner.${k}`, v])),
  launch: launch.map(t => `${t.minDaysBefore}:${t.refundPercent}`).join(',')
})

/** The booking terms' version under these rules: the words' own version while they say today's defaults */
export const bookingTermsVersion = (r: Pick<BookingRules, 'holdMinutes'>, p: PartnerAnswerRules = PARTNER_ANSWER_DEFAULTS, launch: RefundTier[] = LAUNCH_TERMS) => termsVersionFor(termsQuoted(r, p, launch), termsQuoted(BOOKING_DEFAULTS, PARTNER_ANSWER_DEFAULTS, LAUNCH_TERMS))

export const bookingWords = (r: BookingRules, p: PartnerAnswerRules = PARTNER_ANSWER_DEFAULTS, launch: RefundTier[] = LAUNCH_TERMS, host: Pick<HostBookingRules, 'quoteAboveGuests'> = HOST_BOOKING_DEFAULTS): BookingWords => ({ holdMinutes: r.holdMinutes, holdsPerContact: r.holdsPerContact, quoteAboveGuests: host.quoteAboveGuests, horizonDays: r.horizonDays, listDays: r.listDays, earliestDays: r.earliestDays ?? 0, sameDayUntil: sameDayHour(r.sameDayUntil), weekendNights: ruleNights(r.weekendNights ?? BOOKING_DEFAULTS.weekendNights), midweekNights: ruleNights(r.midweekNights ?? BOOKING_DEFAULTS.midweekNights), cheapestWeeks: r.cheapestWeeks ?? BOOKING_DEFAULTS.cheapestWeeks, partnerAnswer: { ...p }, launchTerms: launch.map(t => ({ ...t })), termsVersion: bookingTermsVersion(r, p, launch) })
export const DEFAULT_BOOKING_WORDS = bookingWords(BOOKING_DEFAULTS)
