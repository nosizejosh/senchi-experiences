/**
 * The weather change's calls as settings (#651, D267, D268): System →
 * Weather. Each default is how D261 was built, so nothing changes until a
 * sys-admin changes it. A change keeps the rules it was asked under (its
 * `rules` snapshot); offers follow the rules of the moment.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface WeatherRules {
  [k: string]: number | string
  /** A payment for a change that arrives after its deadline, or a second one: refunded by itself (D71), or raised for the host's owners and admins to refund */
  latePayment: 'refund' | 'raise'
  /** Groups paying in shares (#642, D288): not offered, or offered with a dearer change paid by the organiser, or by each payer in proportion to their share. Money back always goes to each payer by their share */
  shares: 'off' | 'organiser' | 'everyone'
  /** Hours the guest has to pay a dearer change after the last yes */
  payHours: number
  /** …but never later than this many hours before the stop (as it stands, and the new one) */
  beforeStopHours: number
  /** What a swap gives back for the dropped stop: its own terms on the day, always in full (the host bears it), or a set percentage */
  swapRefund: 'terms' | 'full' | 'percent'
  /** The percentage, when `swapRefund` is `percent` */
  swapRefundPercent: number
  /** Indoor swaps offered, 0 for none */
  maxSwaps: number
  /** How many times one stop may move to the next day, 0 for never */
  nextDayMoves: number
}

export const WEATHER_RULES: RuleGroup<WeatherRules> = {
  key: 'weather',
  title: 'Weather changes',
  intro: 'How a weather-hit stop moves to the next day or is swapped for an indoor one (D261). A change keeps the rules it was asked under; new asks follow these.',
  fields: [
    { key: 'latePayment', kind: 'choice', label: 'A payment after the deadline, or a second one for the same change', help: 'It bought nothing. Refund by itself, as a late payment is; or raise it for the host\'s owners and admins to refund with two-step sign-in.', options: [{ value: 'refund', label: 'Refund it in full by itself' }, { value: 'raise', label: 'Raise it for the host to refund' }] },
    { key: 'shares', kind: 'choice', label: 'Groups paying in shares', help: 'The organiser asks, on the booking page. When each pays their part, the change goes ahead only once every part is in; if one is missing at the deadline, nothing changes and every part goes back. A cheaper change always gives each payer back their own part.', options: [{ value: 'off', label: 'Not offered: ask a person' }, { value: 'organiser', label: 'Offered: the organiser pays what is more' }, { value: 'everyone', label: 'Offered: each pays their part of what is more' }] },
    { key: 'payHours', kind: 'number', label: 'Time to pay a dearer change after the last yes', unit: 'hours', min: 1, max: 72 },
    { key: 'beforeStopHours', kind: 'number', label: '…but never later than this before the stop', help: 'Before the stop as it stands and the new one, so a guest can\'t wait to see the day\'s weather.', unit: 'hours', min: 0, max: 24 },
    { key: 'swapRefund', kind: 'choice', label: 'What a swap gives back for the dropped stop', help: 'The dropped partner keeps what its terms keep either way; with more back, the host bears the difference.', options: [{ value: 'terms', label: 'Its own terms on the day' }, { value: 'full', label: 'Always in full (the host bears it)' }, { value: 'percent', label: 'A set percentage' }] },
    { key: 'swapRefundPercent', kind: 'number', label: 'Percentage given back', unit: 'percent', min: 0, max: 100, showIf: { key: 'swapRefund', equals: 'percent' } },
    { key: 'maxSwaps', kind: 'number', label: 'Indoor swaps offered', help: '0 turns swaps off.', unit: 'count', min: 0, max: 5 },
    { key: 'nextDayMoves', kind: 'number', label: 'Times a stop can move to the next day', help: '0 turns the next day off.', unit: 'count', min: 0, max: 2 }
  ],
  defaults: { latePayment: 'refund', shares: 'off', payHours: 24, beforeStopHours: 2, swapRefund: 'terms', swapRefundPercent: 100, maxSwaps: 3, nextDayMoves: 1 }
}
