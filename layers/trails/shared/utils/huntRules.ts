/**
 * A hunt's rules as settings (#934, D267, D386): System → Planner. A hunt
 * keeps the ones it was opened under, so a change never moves the goalposts
 * for teams already playing.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface HuntRules {
  [k: string]: number | string
  waitMinutes: number
  teamPeople: number
  peoplePerMarshal: number
  daylightMinutes: number
  longestHours: number
}

export const HUNT_RULES: RuleGroup<HuntRules> = {
  key: 'hunts',
  title: 'Go hunts',
  intro: 'How a hunt between teams is opened and played. A hunt always starts after sunrise, ends before sunset, has a marshal and never uses a treasure by the water; these set how much room it leaves.',
  applies: 'Applies to hunts opened from now on. One already open keeps the rules it was opened under.',
  fields: [
    { key: 'waitMinutes', kind: 'number', label: 'Between a team\'s finds', help: 'A team\'s next find counts only after this, so running gains nothing.', unit: 'minutes', min: 2, max: 30 },
    { key: 'teamPeople', kind: 'number', label: 'People in a team, at most', unit: 'count', min: 2, max: 10 },
    { key: 'peoplePerMarshal', kind: 'number', label: 'People one marshal looks after', help: 'Counted on the whole group on the plan.', unit: 'count', min: 2, max: 15 },
    { key: 'daylightMinutes', kind: 'number', label: 'Ends before sunset by at least', unit: 'minutes', min: 30, max: 180 },
    { key: 'longestHours', kind: 'number', label: 'The longest a hunt runs', unit: 'hours', min: 1, max: 6 }
  ],
  defaults: { waitMinutes: 10, teamPeople: 4, peoplePerMarshal: 6, daylightMinutes: 60, longestHours: 3 }
}
