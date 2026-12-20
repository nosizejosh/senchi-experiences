/**
 * The launch cancellation terms, Paystack's fee and the largest transfer as
 * settings (#659, D267, D272). Each default is the code's number as built.
 *
 * - Launch terms (System → Themes): what a guest gets back when neither the
 *   stop nor the occasion has its own terms (D9). Never more than the default
 *   partner scale lets us recover (D9_PARTNER_SCALE). A booking keeps the
 *   launch terms it was made under (`booking.launch_terms`).
 * - Paystack (System → Payments): its fee in Ghana, grossed into net-rate
 *   guest prices when a product is saved, and counted in margins and reports;
 *   and the largest payout Pay now sends as one transfer.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { LAUNCH_TERMS, refundPercent, type RefundTier } from '../../../catalogue/shared/utils/cancellation'
import { D9_PARTNER_SCALE } from './payouts'

export interface LaunchTermsRules {
  [k: string]: number | string
  /** This many days or more before the first day… */
  firstDays: number
  /** …gives back this share */
  firstPercent: number
  /** From this many days (up to the first step)… */
  secondDays: number
  /** …this share */
  secondPercent: number
  /** And closer than that, this share */
  lastPercent: number
}

const tierAt = (days: number) => [...LAUNCH_TERMS].sort((a, b) => b.minDaysBefore - a.minDaysBefore).filter(t => t.minDaysBefore <= days)[0]!

/** The launch terms as built (D9): 14/100, 7/50, 0/0 */
export const LAUNCH_TERMS_DEFAULTS: LaunchTermsRules = {
  firstDays: LAUNCH_TERMS[0]!.minDaysBefore,
  firstPercent: LAUNCH_TERMS[0]!.refundPercent,
  secondDays: LAUNCH_TERMS[1]!.minDaysBefore,
  secondPercent: LAUNCH_TERMS[1]!.refundPercent,
  lastPercent: tierAt(0).refundPercent
}

/** The settings as a refund scale, as a booking keeps it */
export const launchTermsOf = (s: LaunchTermsRules): RefundTier[] => [
  { minDaysBefore: s.firstDays, refundPercent: s.firstPercent },
  { minDaysBefore: s.secondDays, refundPercent: s.secondPercent },
  { minDaysBefore: 0, refundPercent: s.lastPercent }
]

/** The first day, counting back, where these terms give back more than the default partner scale lets us recover (D9); null when none */
export function beatsPartner(s: LaunchTermsRules): number | null {
  const terms = launchTermsOf(s)
  const partner = [...D9_PARTNER_SCALE].sort((a, b) => b.minDaysBefore - a.minDaysBefore)
  for (let d = 0; d <= 120; d++) {
    const keeps = partner.find(t => d >= t.minDaysBefore)?.partnerKeepsPercent ?? 100
    if (refundPercent(terms, d) > 100 - keeps) return d
  }
  return null
}

export const LAUNCH_TERMS_RULES: RuleGroup<LaunchTermsRules> = {
  key: 'launch-terms',
  title: 'Launch cancellation terms',
  intro: 'What a guest gets back on cancelling when neither the stop nor the occasion has terms of its own (D9). Never more than partners\' default terms let us recover. The booking terms, the experience pages and Help say them. A booking keeps the terms it was made under; new bookings follow these, and a change is a new version of the booking terms.',
  fields: [
    { key: 'firstDays', kind: 'number', label: 'Cancelled this many days or more before', unit: 'days', min: 1, max: 90 },
    { key: 'firstPercent', kind: 'number', label: '…gives back', unit: 'percent', min: 0, max: 100 },
    { key: 'secondDays', kind: 'number', label: 'From this many days before', help: 'Up to the step above.', unit: 'days', min: 0, max: 89 },
    { key: 'secondPercent', kind: 'number', label: '…gives back', unit: 'percent', min: 0, max: 100 },
    { key: 'lastPercent', kind: 'number', label: 'Closer than that, gives back', unit: 'percent', min: 0, max: 100 }
  ],
  defaults: LAUNCH_TERMS_DEFAULTS,
  cross: (s) => {
    if (s.secondDays >= s.firstDays) return 'The second step must start fewer days before than the first.'
    if (s.firstPercent < s.secondPercent || s.secondPercent < s.lastPercent) return 'Cancelling later can\'t give back more than cancelling earlier.'
    const d = beatsPartner(s)
    return d == null ? null : `${d} ${d === 1 ? 'day' : 'days'} before, these give back more than partners' default terms let us recover (D9).`
  }
}

export interface PaystackRules {
  [k: string]: number | string
  /** Paystack's fee on a Ghana payment, in hundredths of a percent (195 is 1.95%) */
  feeBp: number
  /** Pay now sends at most this in one transfer; above it, pay by hand (D12) */
  transferCapPesewas: number
}

/** As built: Paystack's published 1.95%, and D12's GH₵20,000 */
export const PAYSTACK_DEFAULTS: PaystackRules = { feeBp: 195, transferCapPesewas: 2_000_000 }

export const PAYSTACK_RULES: RuleGroup<PaystackRules> = {
  key: 'paystack',
  title: 'Paystack fees and transfers',
  intro: 'Paystack\'s fee is grossed into net-rate guest prices, so changing it changes the guest price of each such product the next time it is saved (prices already shown and bookings made keep theirs); margins, rate-card floors, affiliate shares and the monthly totals count it from then on. Set it when Paystack changes its own price. Pay now sends one transfer up to the cap.',
  fields: [
    { key: 'feeBp', kind: 'number', label: 'Paystack\'s fee in Ghana', help: 'Paystack\'s published price for local payments (cards and mobile money).', unit: 'basisPoints', min: 0, max: 500 },
    { key: 'transferCapPesewas', kind: 'number', label: 'The largest payout sent as one transfer', help: 'Above it, pay by hand and mark it paid. Paystack\'s own limit in Ghana is GH₵50,000 a transfer.', unit: 'pesewas', min: 10_000, max: 5_000_000 }
  ],
  defaults: PAYSTACK_DEFAULTS
}

/** The fee as a fraction: 195 → 0.0195 */
export const feeRate = (s: Pick<PaystackRules, 'feeBp'>) => s.feeBp / 10_000
