/**
 * The starter places' settings (#1306, D267, D482): 82Brands' own, in System → Scouts.
 */
import type { RuleField, RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface BaseRules {
  [k: string]: number | string
  sights: string
  stays: string
  markets: string
  /** The most one scout's phone is given */
  mostOnPhone: number
  /** Two names this much the same, close together, are one place */
  alikePercent: number
  /** A prospect farther than this from the place it was started from is another place */
  farMetres: number
  /** The first of each month, once they have been read by hand */
  monthly: string
}

const shown = (key: string, label: string, help: string): RuleField => ({ key, kind: 'choice', label, help, options: [{ value: 'yes', label: 'Scouts see them' }, { value: 'no', label: 'Scouts don\'t' }] })

export const BASE_RULES: RuleGroup<BaseRules> = {
  key: 'starter-places',
  title: 'Starter places',
  intro: 'What scouts are shown of the places PlacesGH lists, in their own open areas. They are leads: nobody of ours has checked them.',
  applies: 'Applies the next time a scout\'s phone has signal.',
  appliesTo: 'They apply the next time a scout\'s phone has signal.',
  fields: [
    shown('sights', 'Sights and culture', 'Attractions, heritage sites, museums, parks, beaches, arts centres, theatres and cinemas.'),
    shown('stays', 'Places to stay', 'Hotels, guest houses and resorts.'),
    shown('markets', 'Markets and event spaces', 'A market can lead to weavers, bead makers and cooks.'),
    { key: 'mostOnPhone', kind: 'number', label: 'The most on one scout\'s phone', help: 'The nearest to the middle of their areas. More of them use more of the scout\'s data.', unit: 'count', min: 10, max: 300 },
    { key: 'alikePercent', kind: 'number', label: 'Names this much alike are one place', help: 'Only when they are also as close as the atlas\'s own distance. Huhunya Waterfalls and Huhunya Waterfall are 97% alike, Grace Guest House and Peace Guest House 86%.', unit: 'percent', min: 70, max: 100 },
    { key: 'farMetres', kind: 'number', label: 'Too far away to be the same place', help: 'A scout who starts from a place on the list and adds one farther off than this found something else, so the first stays on the list.', unit: 'metres', min: 100, max: 20_000 },
    { key: 'monthly', kind: 'choice', label: 'Read PlacesGH\'s list again each month', help: 'Only once you have read it yourself, and not after you take it all out.', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] }
  ],
  defaults: { sights: 'yes', stays: 'yes', markets: 'yes', mostOnPhone: 100, alikePercent: 90, farMetres: 1000, monthly: 'yes' }
}
