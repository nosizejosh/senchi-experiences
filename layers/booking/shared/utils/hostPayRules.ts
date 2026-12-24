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
