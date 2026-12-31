/**
 * Starter places' settings (#1306, D267, D480): 82Brands' own, in System →
 * Starter places.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { PLACE_USES, type PlaceUse } from './starter'

export interface StarterRules {
  [k: string]: number | string
  /** The most a scout's phone holds for each open area, those nearest its middle */
  perArea: number
  /** The most places one scout can prove in a day */
  aDay: number
  /** The same name and use this close is one place */
  sameMetres: number
  /** Further than this from where the open data had it, the scout is asked to look again */
  farMetres: number
}
const SHOWN = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]
const uses = Object.keys(PLACE_USES) as PlaceUse[]

export const STARTER_RULES: RuleGroup<StarterRules> = {
  key: 'starter',
  title: 'What scouts are asked to check',
  intro: 'Which starter places scouts see on their phones, in their own open areas.',
  noun: 'what scouts are asked to check',
  applies: 'Scouts\' phones follow the next time they have signal.',
  appliesTo: 'Scouts\' phones follow the next time they have signal.',
  fields: [
    ...uses.map(u => ({ key: `show_${u}`, kind: 'choice' as const, label: PLACE_USES[u].label, help: PLACE_USES[u].help, options: SHOWN })),
    { key: 'perArea', kind: 'number', label: 'The most on a phone for one area', help: 'Those nearest the middle of the area come first. More come as these are settled.', min: 20, max: 500, unit: 'count' },
    { key: 'aDay', kind: 'number', label: 'The most one scout can prove in a day', help: 'A phone that goes wrong, or a hand that hurries, stops here.', min: 5, max: 1000, unit: 'count' },
    { key: 'sameMetres', kind: 'number', label: 'The same name this close is one place', help: 'Used as open data is brought in, and when a scout adds a place we have.', min: 10, max: 5000, unit: 'metres' },
    { key: 'farMetres', kind: 'number', label: 'Ask the scout to look again beyond', help: 'How far they stand from where the open data had it. They can still save it.', min: 50, max: 20_000, unit: 'metres' }
  ],
  defaults: { ...Object.fromEntries(uses.map(u => [`show_${u}`, 'yes'])), perArea: 200, aDay: 100, sameMetres: 300, farMetres: 500 } as StarterRules
}
export const shownUses = (r: StarterRules): PlaceUse[] => uses.filter(u => r[`show_${u}`] === 'yes')
