/**
 * What a pack needs before a scout can send it (#1103, D267, D444): 82Brands'
 * own, in System → Scouts.
 */
import type { RuleField, RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface PackRules {
  [k: string]: number | string
  rates: string
  included: string
  words: string
  days: string
  notice: string
  meeting: string
  /** water_tour | always | never */
  papers: string
  fewestPhotos: number
  mostPhotos: number
  /** Photos of each paper: a licence has two sides */
  mostPapers: number
}

const needed = (key: string, label: string): RuleField => ({ key, kind: 'choice', label, options: [{ value: 'yes', label: 'Needed' }, { value: 'no', label: 'If they have it' }] })

export const PACK_RULES: RuleGroup<PackRules> = {
  key: 'scout-packs',
  title: 'What a pack needs',
  intro: 'What a scout must fill in before a pack can be sent to us.',
  applies: 'Applies to packs sent from now on. Ones already sent stay.',
  fields: [
    needed('rates', 'What they charge'),
    needed('included', 'What is included'),
    needed('words', 'What happens, in their own words'),
    needed('days', 'Days and places'),
    needed('notice', 'Notice they need'),
    needed('meeting', 'Where guests meet them'),
    { key: 'papers', kind: 'choice', label: 'Photos of the licence and the insurance', help: 'We can\'t publish a water or tour product without the operator\'s licence.', options: [{ value: 'water_tour', label: 'Needed for water and tours' }, { value: 'always', label: 'Always needed' }, { value: 'never', label: 'If they have them' }] },
    { key: 'fewestPhotos', kind: 'number', label: 'Fewest photos', unit: 'count', min: 0, max: 12 },
    { key: 'mostPhotos', kind: 'number', label: 'Most photos', unit: 'count', min: 1, max: 12 },
    { key: 'mostPapers', kind: 'number', label: 'Most photos of each paper', help: 'Two sides of a licence, say.', unit: 'count', min: 1, max: 6 }
  ],
  defaults: { rates: 'yes', included: 'yes', words: 'no', days: 'yes', notice: 'yes', meeting: 'yes', papers: 'water_tour', fewestPhotos: 3, mostPhotos: 6, mostPapers: 2 },
  cross: s => s.fewestPhotos > s.mostPhotos ? 'The fewest photos can\'t be more than the most.' : null
}
