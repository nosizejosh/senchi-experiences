/**
 * The group size a host prices itself, and when its Today calls things late
 * or coming due (#674, D267, D295): a host rule with a platform default.
 * System → Bookings sets the platform's; a host's owner may set its own in
 * Settings → Booking rules. The defaults are the numbers the code had (#657).
 * A booking keeps the status it was made with; Today is a view, so it follows
 * its two windows at once.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface HostBookingRules {
  [k: string]: number | string
  /** A group larger than this asks the host for a quote instead of booking (D5, D81) */
  quoteAboveGuests: number
  /** Hours before an unanswered quote request shows as late on the host's Today (PRD) */
  quoteLateHours: number
  /** Days before its due date a balance shows on the host's Today */
  balanceAheadDays: number
  /** Who pays what is more when staff move a booking a group pays in shares to a dearer day (#965, D393) */
  groupMoves: 'organiser' | 'everyone'
}

export const HOST_BOOKING_DEFAULTS: HostBookingRules = { quoteAboveGuests: 10, quoteLateHours: 24, balanceAheadDays: 7, groupMoves: 'organiser' }

export const HOST_BOOKING_RULES: RuleGroup<HostBookingRules> = {
  key: 'host-bookings',
  title: 'Group size and Today',
  inSentence: 'the group size and Today',
  intro: 'The largest group that books straight away, and when Today turns a quote request red or starts showing a balance, and who in a group pays when its new date costs more.',
  appliesTo: 'New bookings follow the group size; a booking or request already made stays as it is. Today follows its two windows at once. A change of date follows the rule of the day it is made.',
  hostOwned: true,
  fields: [
    { key: 'quoteAboveGuests', kind: 'number', label: 'Groups larger than this ask for a quote', help: 'Nothing is held or paid until the host prices it. The Book screen, occasion pages and AI assistants say this number. An occasion\'s own largest group (System → Themes) still limits the planner.', unit: 'count', min: 2, max: 100 },
    { key: 'quoteLateHours', kind: 'number', label: 'A quote request shows as late after', help: 'Red on Today, and in the late email.', unit: 'hours', min: 1, max: 168 },
    { key: 'balanceAheadDays', kind: 'number', label: 'Balances show on Today this long before they fall due', unit: 'days', min: 1, max: 30 },
    { key: 'groupMoves', kind: 'choice', label: 'When you move a booking a group pays in shares to a dearer day, what is more is paid by', help: 'The Change date box says who is asked for what before you save. A cheaper day comes off what is still to pay, whichever you choose.', options: [{ value: 'organiser', label: 'The organiser who booked' }, { value: 'everyone', label: 'Everyone still paying, by their share' }] }
  ],
  defaults: HOST_BOOKING_DEFAULTS
}
