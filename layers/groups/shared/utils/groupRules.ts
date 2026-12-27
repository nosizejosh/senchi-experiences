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
  /** Who can join a plan when it is first shared, unless its organiser picks the other (#1130, D428) */
  joinBy: 'link' | 'ask'
  /** Requests that may wait on one plan at a time */
  asksWaiting: number
  /** Plans one number may be waiting on at a time */
  asksEach: number
  /** Requests this close together go to the organisers as one message */
  asksGapMinutes: number
  /** At least this long between two messages to a plan's organisers about people asking (#1130) */
  asksApartMinutes: number
  /** Days a no, or someone taken out, keeps its first name and line; the block itself lasts as long as the plan */
  asksKeptDays: number
}

export const GROUP_RULES: RuleGroup<GroupRules> = {
  key: 'groups',
  title: 'Shared plans',
  intro: 'How many people a shared plan takes and names, who can join one, and when a surprise\'s stop opens for its guest of honour. A change applies from now; a plan already fuller keeps everyone, and a list already longer keeps its names.',
  fields: [
    { key: 'membersMax', kind: 'number', label: 'People who may join one plan', help: 'Members with their own link, not names on the list. At most 200: a day is priced for up to 200 guests.', unit: 'count', min: 10, max: 200 },
    { key: 'rosterMax', kind: 'number', label: 'People a plan\'s list can name', help: 'At most 200: a day is priced for up to 200 guests.', unit: 'count', min: 10, max: 200 },
    { key: 'surpriseOpenBeforeMinutes', kind: 'number', label: 'A surprise\'s stop opens before it starts', help: 'When the plan reveals stop by stop.', unit: 'minutes', min: 0, max: 240, step: 5 },
    { key: 'joinBy', kind: 'choice', label: 'Who can join a new plan, to begin with', help: 'Its organiser is shown both, and can change it at any time.', options: [{ value: 'link', label: 'Anyone with the link' }, { value: 'ask', label: 'Ask to join' }] },
    { key: 'asksWaiting', kind: 'number', label: 'People who may wait to be let in to one plan', help: 'After that, the page asks people to come back later.', unit: 'count', min: 5, max: 200 },
    { key: 'asksEach', kind: 'number', label: 'Plans one phone number may be waiting on at once', unit: 'count', min: 1, max: 20 },
    { key: 'asksGapMinutes', kind: 'number', label: 'Requests this close together go as one message', help: 'The organisers are messaged this long after the first one. The plan\'s page shows each at once.', unit: 'minutes', min: 1, max: 120 },
    { key: 'asksApartMinutes', kind: 'number', label: 'The organisers are messaged about requests at most once in', help: 'Requests in between wait for the next message. The plan\'s page shows each at once.', unit: 'minutes', min: 5, max: 1440 },
    { key: 'asksKeptDays', kind: 'number', label: 'A no keeps the person\'s first name for', help: 'So an organiser can change their mind. After that the plan still remembers the no, but not who it was.', unit: 'days', min: 1, max: 60 }
  ],
  defaults: { membersMax: 200, rosterMax: 200, surpriseOpenBeforeMinutes: 30, joinBy: 'link', asksWaiting: 30, asksEach: 5, asksGapMinutes: 5, asksApartMinutes: 60, asksKeptDays: 14 }
}
