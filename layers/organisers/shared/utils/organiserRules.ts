/**
 * Tour organisers' settings (#892, D267, D415 to D418): the switch, how big
 * and how many their trips are, and when joining closes. 82Brands' own, in
 * System → Groups and split payment.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface OrganiserRules {
  [k: string]: number | string
  open: 'on' | 'off'
  /** The largest group an organiser may plan and open, whatever the occasion's own largest (D418) */
  groupMax: number
  /** Trips one organiser can have open to join at once */
  tripsOpen: number
  /** Places one person can take, their own included */
  placesEach: number
  /** Joining closes this long before the trip, unless the organiser picks another day */
  closeDaysBefore: number
  /** An organiser sees the numbers travellers shared until this long after the trip (D417) */
  numbersDays: number
  /** What they earn on a booking from their trips or their page: a share of what 82Brands kept, in basis points (#992, D429) */
  shareBp: number
}

export const ORGANISER_RULES: RuleGroup<OrganiserRules> = {
  key: 'organisers',
  title: 'Tour organisers',
  intro: 'People you approve in System → Organisations who run group trips: a public page, and trips anyone with the link can join. Each traveller pays their own share here, never to the organiser.',
  applies: 'Applies at once. Off, every organiser\'s page closes, nobody can apply and nobody new can join a trip; people already in keep their plan.',
  fields: [
    { key: 'open', kind: 'choice', label: 'Tour organisers', help: 'Keep it off on the live site until the lawyer has read the organiser agreement and the privacy notice.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'groupMax', kind: 'number', label: 'The largest group an organiser can plan', help: 'Above an occasion\'s own largest group too. The host still prices any group over its own quote size first.', unit: 'count', min: 10, max: 200 },
    { key: 'tripsOpen', kind: 'number', label: 'Trips an organiser can have open at once', unit: 'count', min: 1, max: 50 },
    { key: 'placesEach', kind: 'number', label: 'Places one person can take on a trip', help: 'Themselves and the people they bring.', unit: 'count', min: 1, max: 20 },
    { key: 'closeDaysBefore', kind: 'number', label: 'Joining closes before the trip by', help: 'What a new trip starts with; the organiser can pick another day.', unit: 'days', min: 0, max: 60 },
    { key: 'numbersDays', kind: 'number', label: 'An organiser sees shared phone numbers after the trip for', help: 'Only the numbers travellers chose to share with them.', unit: 'days', min: 0, max: 14 },
    { key: 'shareBp', kind: 'number', label: 'An organiser\'s share of our margin', help: 'On each booking from their trips or their page, once the trip is over: a share of what 82Brands kept, less after a refund. 0 pays nothing. A booking keeps the share it was made with. One organiser can have their own in Gift cards and codes, Affiliates.', unit: 'basisPoints', min: 0, max: 5000 }
  ],
  defaults: { open: 'off', groupMax: 40, tripsOpen: 10, placesEach: 10, closeDaysBefore: 7, numbersDays: 1, shareBp: 1000 }
}
