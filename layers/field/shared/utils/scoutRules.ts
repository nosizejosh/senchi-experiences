/**
 * Scouts' settings (#1102, D267, D442): 82Brands' own, in System → Scouts.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface ScoutRules {
  [k: string]: number | string
  /** The same phone this close is the same business */
  duplicateMetres: number
  /** A pin this far past an area's edge still counts as in it */
  edgeMetres: number
  /** Prospects one scout can add in a day */
  prospectsADay: number
}

export const SCOUT_RULES: RuleGroup<ScoutRules> = {
  key: 'scouts',
  title: 'Scouts',
  intro: 'What a scout can add, and when two prospects are the same business.',
  applies: 'Applies to prospects added or moved from now on. Ones already there stay.',
  fields: [
    { key: 'duplicateMetres', kind: 'number', label: 'The same phone this close is the same business', help: 'A second prospect with that phone inside this distance is refused. Farther apart, one owner can have two places.', unit: 'metres', min: 10, max: 2000 },
    { key: 'edgeMetres', kind: 'number', label: 'A pin counts as in an area up to this far past its edge', help: 'A phone\'s own position can be out by this much.', unit: 'metres', min: 0, max: 5000 },
    { key: 'prospectsADay', kind: 'number', label: 'Prospects one scout can add in a day', unit: 'count', min: 5, max: 500 }
  ],
  defaults: { duplicateMetres: 50, edgeMetres: 300, prospectsADay: 60 }
}
