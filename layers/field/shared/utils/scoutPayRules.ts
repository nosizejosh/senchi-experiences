/**
 * What a scout is paid (#1107, D267, D503): 82Brands' own, in System →
 * Scouts' pay. The amounts, the days in the field and the days a first
 * booking counts are the Senchi Scouts doc's.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface ScoutPayRules {
  [k: string]: number | string
  /** off | on: worked out and put on the payout list */
  pay: string
  basePesewas: number
  /** Days in the field a month needs before it earns the base, and the transport and data with it */
  fieldDays: number
  transportPesewas: number
  /** The scout's fee. A partner whose tip brings another partner earns it too (D508, #1373) */
  partnerPesewas: number
  bookingPesewas: number
  /** From the day a partner is first on sale; 0: whenever it comes */
  bookingDays: number
  /** Days after a fee was earned that it can still be taken back */
  clawBackDays: number
}

const cedis = { kind: 'number', unit: 'pesewas', step: 100, min: 0 } as const

export const SCOUT_PAY_RULES: RuleGroup<ScoutPayRules> = {
  key: 'scout-pay',
  title: 'Scouts\' pay',
  intro: 'What a scout earns, worked out from what they did and put on the payout list every Monday. Withholding tax is the individuals\' rate in System → Taxes.',
  applies: 'Applies to what is earned from now on. What was earned before keeps its amount. How long a fee can be taken back goes for earlier fees too.',
  noun: 'scouts\' pay',
  reviewNote: 'Switched on, it counts from this moment. Pay by hand for anything earned before it, earlier today too.',
  fields: [
    { key: 'pay', kind: 'choice', label: 'Work out scouts\' pay', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'basePesewas', label: 'Base, a month', ...cedis, max: 500_000 },
    { key: 'fieldDays', kind: 'number', label: 'Days in the field that earn the base', help: 'A day counts when they logged a visit or added a prospect. Fewer in a month earn no base, and no transport and data.', unit: 'days', min: 1, max: 26 },
    { key: 'transportPesewas', label: 'Transport and data, with the base', ...cedis, max: 200_000 },
    { key: 'partnerPesewas', label: 'For each verified partner', help: 'When it is earned is set in Packs to check. A partner who brings another partner by a tip earns the same, also while scouts\' pay is off.', ...cedis, max: 100_000 },
    { key: 'bookingPesewas', label: 'When a partner\'s first booking is completed', ...cedis, max: 200_000 },
    { key: 'bookingDays', kind: 'number', label: 'That booking counts if it is completed within', help: 'From the day the partner is first on sale. 0: whenever it comes.', unit: 'days', min: 0, max: 730 },
    { key: 'clawBackDays', kind: 'number', label: 'A fee can be taken back for', help: 'When a partner\'s details prove false, or they say they never agreed.', unit: 'days', min: 0, max: 365 }
  ],
  defaults: { pay: 'off', basePesewas: 40_000, fieldDays: 12, transportPesewas: 15_000, partnerPesewas: 8_000, bookingPesewas: 10_000, bookingDays: 90, clawBackDays: 60 }
}
