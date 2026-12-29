/**
 * In-stay ordering as settings (#66, D267, D310, D311): a host rule with a
 * platform default. System → Bookings sets the platform's; a host's owner may
 * set its own in Settings → Booking rules. An order keeps the time to pay it
 * was given (`stay_order.hold_until`).
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface InStayRules {
  [k: string]: number | string
  /** Minutes an order's places are held while the guest pays */
  payMinutes: number
  /** After this long unseen, the guest is told to ask a person and the order is late on Today */
  unseenMinutes: number
  /** The most people one thing can be ordered for */
  maxPeople: number
  /** On the day guests leave, meals and extras are offered up to this hour */
  checkoutHour: number
  /** On a stay a company pays for on credit, its orders go on the company's invoice up to this much for the stay; 0 for none (#723) */
  creditMaxPesewas: number
  /** Whether a guest can move or cancel their own order (#724) */
  guestChanges: 'on' | 'off'
  /** …up to this many hours before its time */
  changeHours: number
  /** A partner is still told of an order this many hours after its time (#1007, D462): paid at 18:02 for 18:00, they can still come */
  partnerLateHours: number
  /** When staff change a stay's dates (#793, D366): its orders move with it and what can't is refunded, or the change is refused */
  stayMoves: 'move' | 'refuse'
  /** Days the host app keeps Today on a phone that has had no signal */
  phoneDays: number
}

export const IN_STAY_DEFAULTS: InStayRules = { payMinutes: 15, unseenMinutes: 15, maxPeople: 10, checkoutHour: 11, creditMaxPesewas: 100_000, guestChanges: 'on', changeHours: 2, partnerLateHours: 2, stayMoves: 'move', phoneDays: 3 }

export const IN_STAY_RULES: RuleGroup<InStayRules> = {
  key: 'in-stay',
  title: 'In-stay ordering',
  intro: 'What guests order from the QR card in their flat, and the host app. An order keeps the time to pay it was given; new orders follow these.',
  hostOwned: true,
  applies: 'New orders follow them; earlier ones keep theirs.',
  appliesTo: 'New orders follow them; earlier ones keep theirs. A change of dates follows the rule of the day it is made.',
  fields: [
    { key: 'payMinutes', kind: 'number', label: 'Time to pay for an order', help: 'Its places are held this long. Paystack\'s checkout must fit inside it, and no longer than a checkout link is reused (30 minutes).', unit: 'minutes', min: 10, max: 30 },
    { key: 'unseenMinutes', kind: 'number', label: 'An order nobody has seen is late after', help: 'The guest is told to ask a person, and it turns red on Today.', unit: 'minutes', min: 5, max: 120 },
    { key: 'maxPeople', kind: 'number', label: 'The most people one thing can be ordered for', help: 'A ride takes as many as its biggest vehicle, when that is more.', unit: 'count', min: 1, max: 50 },
    { key: 'checkoutHour', kind: 'number', label: 'On the last day, meals and extras up to', help: 'Transfers and outings that day are offered at any hour.', unit: 'clock', min: 8, max: 18 },
    { key: 'creditMaxPesewas', kind: 'number', label: 'On a stay a company pays for on credit, orders go on its invoice up to', help: 'In all, for the stay, and never past the company\'s own credit limit. 0: guests there can\'t order.', unit: 'pesewas', min: 0, max: 10_000_000 },
    { key: 'guestChanges', kind: 'choice', label: 'Guests moving or cancelling their own order', help: 'Never once it is on its way, nor a partner\'s thing the partner would keep money for. An order keeps the rule it was placed under.', options: [{ value: 'on', label: 'They can' }, { value: 'off', label: 'They ask a person' }] },
    { key: 'changeHours', kind: 'number', label: '…until this long before its time', unit: 'hours', min: 0, max: 48, showIf: { key: 'guestChanges', equals: 'on' } },
    { key: 'partnerLateHours', kind: 'number', label: 'A partner is still told of an order until this long after its time', help: 'An order paid at the last minute, or while the site was down. Later than this, a person is asked to call them.', unit: 'hours', min: 0, max: 12 },
    { key: 'stayMoves', kind: 'choice', label: 'When you change the dates of a stay that has orders', help: 'Orders move by the same number of days, at the price paid, where the menu offers them then. Never once something is on its way or done.', options: [{ value: 'move', label: 'They move with it, and what can\'t is refunded' }, { value: 'refuse', label: 'The change is refused' }] },
    { key: 'phoneDays', kind: 'number', label: 'The host app keeps Today without signal for', help: 'After that the phone clears it. Taps still waiting are kept until they are sent.', unit: 'days', min: 1, max: 7 }
  ],
  defaults: IN_STAY_DEFAULTS
}
