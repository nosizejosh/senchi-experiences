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
  /** Its own stops join the payout list: on | off (82Brands' own hosts, or one paid another way) */
  payOwn: string
}

export const HOST_PAY_DEFAULTS: HostPayRules = { payOwn: 'on' }

export const HOST_PAY_RULES: RuleGroup<HostPayRules> = {
  key: 'host-pay',
  title: 'Paying hosts',
  intro: 'How 82Brands pays a host for its own stays and experiences while payouts are switched on: its price for each stop, less the taxes in it, once the guest has paid in full and the day is over.',
  applies: 'The next list follows them.',
  appliesTo: 'The next list follows them.',
  hostOwned: true,
  platformOnly: true,
  fields: [
    { key: 'payOwn', kind: 'choice', label: 'Pay it from the payout list', help: 'Off for 82Brands\' own hosts, or one paid another way.', options: [{ value: 'on', label: 'On: its own stops join the list' }, { value: 'off', label: 'Off: paid another way' }] }
  ],
  defaults: HOST_PAY_DEFAULTS
}
