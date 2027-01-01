/**
 * Which paper agreements need a photo or scan (#1436, D538): 82Brands says so
 * for each kind of partner, in System → Agreements, and a sys-admin can set
 * one partner differently on its own page. None to start. An agreement signed
 * on a phone needs none: the app has all of it (D505).
 */
import type { RuleGroup, RuleValues } from '../../../shared/shared/utils/ruleSettings'
import { PARTNER_TYPE_ITEMS, PARTNER_TYPES } from './partnerTypes'

/** One `copy_<kind>` for each kind of partner */
export type PaperCopyRules = RuleValues

export const PAPER_COPY_RULES: RuleGroup<PaperCopyRules> = {
  key: 'paper-agreements',
  title: 'Paper agreements that need a copy',
  intro: 'For which kinds of partner the day a paper agreement was signed needs a photo or scan of it beside it. One partner can be set differently on its own page in Catalogue.',
  noun: 'which paper agreements need a copy',
  applies: 'The next time a day is written down, or something of theirs goes on sale. What is on sale stays.',
  fields: PARTNER_TYPE_ITEMS.map(({ value, label }) => ({ key: `copy_${value}`, kind: 'choice' as const, label, options: [{ value: 'no', label: 'No copy needed' }, { value: 'yes', label: 'Needs a copy' }] })),
  defaults: Object.fromEntries(PARTNER_TYPES.map(t => [`copy_${t}`, 'no']))
}

/** What a sys-admin said of one partner; null goes by its kind */
export const PAPER_COPY_OWN = ['needed', 'not_needed'] as const
export type PaperCopyOwn = typeof PAPER_COPY_OWN[number]
/** Its own answer first, then its kind's. A partner with no kind written down yet is Other, as the page shows it */
export const copyNeeded = (own: string | null, kind: string | null, rules: PaperCopyRules): boolean => own ? own === 'needed' : rules[`copy_${kind ?? 'other'}`] === 'yes'
export const paperCopyWords = (own: string | null) => own === 'needed' ? 'needs a copy' : own === 'not_needed' ? 'no copy needed' : 'as its kind'
