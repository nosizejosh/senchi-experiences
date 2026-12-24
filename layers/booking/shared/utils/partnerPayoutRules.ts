/**
 * How partners are paid through Paystack (#67, D267, D290), as settings in
 * System → Payments. Both only matter while `NUXT_PAYOUTS_ENABLED` is true:
 * the variable is the master switch, and nothing here can turn payouts on.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface PartnerPayoutRules {
  [k: string]: number | string
  /** Split a partner's share to its Paystack subaccount when the guest pays, once the partner would keep all of it: off | on */
  splitAtCheckout: string
  /** An account a partner changed itself is paid only after this many hours, so a stolen login can't redirect a payout */
  changeHoldHours: number
}

/** As built: the Monday list pays everyone; a changed account waits a day */
export const PARTNER_PAYOUT_DEFAULTS: PartnerPayoutRules = { splitAtCheckout: 'off', changeHoldHours: 24 }

export const PARTNER_PAYOUT_RULES: RuleGroup<PartnerPayoutRules> = {
  key: 'partner-payouts',
  title: 'Partner payouts',
  intro: 'How partners are paid through Paystack while payouts are switched on. Splitting sends a partner its share when the guest pays, only on the payment that completes a booking and only once the partner would keep all of it if the guest cancelled. Everything else is paid from the Monday list.',
  applies: 'Checkouts started and accounts changed from now on follow them.',
  appliesTo: 'Checkouts started and accounts changed from now on follow them.',
  fields: [
    { key: 'splitAtCheckout', kind: 'choice', label: 'Pay partners their share at checkout', options: [{ value: 'off', label: 'Off: the Monday list pays them' }, { value: 'on', label: 'On: Paystack splits it to them' }] },
    { key: 'changeHoldHours', kind: 'number', label: 'Wait before paying an account the partner changed', help: 'A first account is paid straight away. 0 means no wait.', unit: 'hours', min: 0, max: 168 }
  ],
  defaults: PARTNER_PAYOUT_DEFAULTS
}
