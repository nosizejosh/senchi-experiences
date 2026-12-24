/**
 * How 82Brands pays a host for its own stays and experiences (#730, D267,
 * D328), as settings: what every host has, and one host's own, both in
 * System → Hosts' payouts. Only 82Brands sets them (`platformOnly`): the host
 * reads its own. Nothing here can turn payouts on: `NUXT_PAYOUTS_ENABLED` is
 * the master switch.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface HostPayRules {
  [k: string]: number | string
  /** Its own stops join the payout list: on | off (paid another way: by hand until payouts are on, 82Brands' own hosts) */
  payOwn: string
}

export const HOST_PAY_DEFAULTS: HostPayRules = { payOwn: 'off' }

export const HOST_PAY_RULES: RuleGroup<HostPayRules> = {
  key: 'host-pay',
  title: 'Paying hosts',
  intro: 'How 82Brands pays a host for its own stays and experiences while payouts are switched on: its price for each stop, less the taxes in it, once the guest has paid in full and the day is over.',
  applies: 'On: stops that are over from today join the next list. Off: what is owed comes off it, for you to pay another way.',
  appliesTo: 'On: stops that are over from today join the next list. Off: what is owed comes off it, for you to pay another way.',
  reviewNote: 'Switching on never brings back a stop that was over before today, so nothing you already paid by hand is paid again. Pay those by hand if you haven\'t.',
  hostOwned: true,
  platformOnly: true,
  fields: [
    { key: 'payOwn', kind: 'choice', label: 'Pay it from the payout list', help: 'Payouts must be switched on first. Keep it off for 82Brands\' own hosts, or one paid another way.', options: [{ value: 'off', label: 'Off: paid another way' }, { value: 'on', label: 'On: its own stops join the list' }] }
  ],
  defaults: HOST_PAY_DEFAULTS
}

/** What 82Brands charges a host (#731, D329): nothing until a value is set */
export interface HostChargeRules {
  [k: string]: number | string
  /** commission | subscription */
  chargeBy: string
  /** Of the host's price for each of its own stops, before taxes */
  commissionPercent: number
  /** A month, taken off what the host is paid */
  monthlyCedis: number
}

export const HOST_CHARGE_DEFAULTS: HostChargeRules = { chargeBy: 'commission', commissionPercent: 0, monthlyCedis: 0 }

export const HOST_CHARGE_RULES: RuleGroup<HostChargeRules> = {
  key: 'host-charge',
  title: 'What 82Brands charges a host',
  inSentence: 'what 82Brands charges a host',
  intro: 'A share of the host\'s own stops, or a subscription a month. Both come off what 82Brands pays the host, and the host sees them on its Payouts. At 0, nothing is charged.',
  applies: 'Bookings made from now on carry a new commission percent. Changing between the two, or the subscription\'s amount, starts with the next month.',
  appliesTo: 'Bookings made from now on carry a new commission percent; earlier ones keep theirs. Changing between the two, or the subscription\'s amount, starts with the next month.',
  hostOwned: true,
  platformOnly: true,
  fields: [
    { key: 'chargeBy', kind: 'choice', label: 'Charge by', options: [{ value: 'commission', label: 'Commission: a share of each of its own stops' }, { value: 'subscription', label: 'Subscription: so much a month' }] },
    { key: 'commissionPercent', kind: 'number', label: 'Commission', help: 'Of the host\'s price before taxes. A partner\'s stop carries none: 82Brands has its markup there.', unit: 'percent', min: 0, max: 30, showIf: { key: 'chargeBy', equals: 'commission' } },
    { key: 'monthlyCedis', kind: 'number', label: 'Subscription a month', help: 'Taken off the host\'s payouts once the month is over; what they can\'t cover waits for the next.', unit: 'cedis', min: 0, max: 10_000, showIf: { key: 'chargeBy', equals: 'subscription' } }
  ],
  defaults: HOST_CHARGE_DEFAULTS
}

/** What it is charged, in the host's words */
export function hostChargeWords(r: Pick<HostChargeRules, 'chargeBy' | 'commissionPercent' | 'monthlyCedis'>): string {
  if (r.chargeBy === 'subscription') return r.monthlyCedis > 0 ? `82Brands charges GH₵${r.monthlyCedis.toLocaleString('en-GB')} a month, taken off these payouts once each month is over.` : '82Brands charges nothing on your own stops.'
  return r.commissionPercent > 0 ? `82Brands keeps ${r.commissionPercent}% of your own stops, before taxes.` : '82Brands charges nothing on your own stops.'
}
