/**
 * Signing the partner agreement on a phone (#1105, D267, D505): 82Brands'
 * own, in System → Agreements.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface AgreementRules {
  [k: string]: number | string
  signing: 'on' | 'off'
  /** The lawyer's word that this form of signing is enough: the live site needs it beside the switch */
  lawyer: 'waiting' | 'yes'
  linkHours: number
  codeMinutes: number
  codes: number
}
export const AGREEMENT_RULES: RuleGroup<AgreementRules> = {
  key: 'agreements',
  title: 'Signing on a phone',
  intro: 'A scout opens the agreement for a partner, who reads it, types their name, ticks each line and confirms with a code sent to their own number. Then we sign.',
  applies: 'Applies at once. Off, no link opens and nobody can sign. What both have signed stays as it is.',
  noun: 'signing',
  reviewNote: 'Switched on, nothing new goes on sale without an agreement both have signed, here or on paper. For paper, put the day under Signed on, on the partner\'s page.',
  fields: [
    { key: 'signing', kind: 'choice', label: 'Sign on a phone', help: 'On the live site it also needs the lawyer\'s yes, below.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'lawyer', kind: 'choice', label: 'The lawyer has said yes', help: 'To the words of the agreement, and that signing this way is enough. Until then the live site stays off whatever the switch says; the test site doesn\'t wait for it.', options: [{ value: 'waiting', label: 'Not yet' }, { value: 'yes', label: 'Yes' }] },
    { key: 'linkHours', kind: 'number', label: 'A link can be signed for', unit: 'hours', min: 1, max: 336 },
    { key: 'codeMinutes', kind: 'number', label: 'A code works for', unit: 'minutes', min: 5, max: 30 },
    { key: 'codes', kind: 'number', label: 'Codes for one link, at most', help: 'Each is a text to their phone. After that the scout makes a new link.', unit: 'count', min: 1, max: 10 }
  ],
  defaults: { signing: 'off', lawyer: 'waiting', linkHours: 72, codeMinutes: 10, codes: 5 }
}
