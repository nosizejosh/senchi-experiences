/**
 * The atlas's settings (#1109, D267, D453): 82Brands' own, in System → Atlas.
 * How many experiences an area needs isn't here: that is the rule R23 (D430).
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface AtlasRules {
  [k: string]: number | string
  /** Two pins this close are the same place */
  nearMetres: number
  /** Names this much the same are asked about */
  alikePercent: number
}

export const ATLAS_RULES: RuleGroup<AtlasRules> = {
  key: 'atlas',
  title: 'Atlas',
  intro: 'Entries with the same name and kind, at the same place or with the same phone, are merged by themselves. Ones that only might be the same are shown, and you choose.',
  noun: 'the atlas\'s settings',
  applies: 'Applies to entries added or changed from now on, and to what is suggested. Ones merged already stay merged.',
  appliesTo: 'They apply to entries added or changed from now on.',
  fields: [
    { key: 'nearMetres', kind: 'number', label: 'Two pins this close are the same place', help: 'A phone\'s own position can be out by 20 metres or more.', unit: 'metres', min: 10, max: 2000 },
    { key: 'alikePercent', kind: 'number', label: 'Ask about names at least this much alike', help: 'Akosombo Kente and Akosombo Kente Weavers are 77% alike, Senchi Kente and Senchi Beads 50%. Only the very same name is merged without asking.', unit: 'percent', min: 40, max: 100 }
  ],
  defaults: { nearMetres: 100, alikePercent: 70 }
}
