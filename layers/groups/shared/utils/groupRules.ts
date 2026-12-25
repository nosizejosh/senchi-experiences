/**
 * Shared plans' limits as settings (#662, D267, D276): System → Groups and
 * split payment, beside the split payment's own (D191). Each defaults to its
 * value as built. They apply from now: a roster already longer stays, and a
 * surprise's stops open by the rule of the moment.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface GroupRules {
  [k: string]: number | string
  /** People a plan's list can name (#100, D176) */
  rosterMax: number
  /** People who may join one shared plan as members (#748); the list above is who's coming, not who has the link */
  membersMax: number
  /** A surprise's stop opens for the guest of honour this long before it starts (#134, D180) */
  surpriseOpenBeforeMinutes: number
}

export const GROUP_RULES: RuleGroup<GroupRules> = {
  key: 'groups',
  title: 'Shared plans',
  intro: 'How many people a shared plan takes and names, and when a surprise\'s stop opens for its guest of honour. A change applies from now; a plan already fuller keeps everyone, and a list already longer keeps its names.',
  fields: [
    { key: 'membersMax', kind: 'number', label: 'People who may join one plan', help: 'Members with their own link, not names on the list. At most 200: a day is priced for up to 200 guests.', unit: 'count', min: 10, max: 200 },
    { key: 'rosterMax', kind: 'number', label: 'People a plan\'s list can name', help: 'At most 200: a day is priced for up to 200 guests.', unit: 'count', min: 10, max: 200 },
    { key: 'surpriseOpenBeforeMinutes', kind: 'number', label: 'A surprise\'s stop opens before it starts', help: 'When the plan reveals stop by stop.', unit: 'minutes', min: 0, max: 240, step: 5 }
  ],
  defaults: { membersMax: 200, rosterMax: 200, surpriseOpenBeforeMinutes: 30 }
}
