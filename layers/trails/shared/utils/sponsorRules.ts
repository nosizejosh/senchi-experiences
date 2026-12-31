/** Sponsors of hunts, as settings (#1114, D267, D518): System → Planner */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { REPORT_FLOOR } from './sponsor'

export interface SponsorRules {
  [k: string]: number | string
  open: 'on' | 'off'
  finishPercent: number
  reportFrom: number
}

export const SPONSOR_RULES: RuleGroup<SponsorRules> = {
  key: 'hunt-sponsors',
  title: 'Sponsors of hunts',
  intro: 'A brand, a mall or a district assembly can pay for a hunt. Its name goes on the places chosen for it and nowhere else, never on a receipt, and afterwards it gets counts: never who played.',
  applies: 'Off, no sponsor can be put on a hunt and none shows anywhere. The other two apply to reports made from now on; one already made stays as it was.',
  appliesTo: 'The switch applies at once. Reports made from now on follow the numbers; one already made stays as it was.',
  fields: [
    { key: 'open', kind: 'choice', label: 'Sponsors of hunts', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'finishPercent', kind: 'number', label: 'A team finished when it found at least', help: 'Of the hunt\'s treasures. Everyone who played in it counts as a finisher.', unit: 'percent', min: 25, max: 100 },
    { key: 'reportFrom', kind: 'number', label: 'A report gives numbers from this many players', help: 'Fewer, and it says so instead: one or two would say who.', unit: 'count', min: REPORT_FLOOR, max: 20 }
  ],
  defaults: { open: 'off', finishPercent: 100, reportFrom: 5 }
}
