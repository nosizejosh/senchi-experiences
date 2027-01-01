/** How trip days are looked after (#1112, D267, D474, D475), as settings on the board's own page. The times to confirm by are the rulebook's: R26 and R27 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface TripDayRules {
  [k: string]: number | string
  /** Nobody took a call: the next person is called after this long */
  callMinutes: number
  /** Everyone is called this many times before the team is told that nobody answered */
  callRounds: number
  /** A partner who hasn't answered is asked again after this long, this many times in all */
  chaseMinutes: number
  chaseTimes: number
  /** Whether the app asks partners again at night, between these minutes of the day. Whoever is on duty is called at any hour */
  nights: 'rest' | 'any'
  nightFrom: number
  nightTo: number
  /** Someone on duty can ask again by hand this long after the last time */
  handMinutes: number
  /** Partners to suggest in place of one that fell through */
  standIns: number
  /** A hospital further than this from a stop isn't called near: the page says to ask 112 */
  hospitalKm: number
  /** An emergency number rung longer ago than this says to ring it again */
  numberDays: number
  /** A driver's name, number and car are kept this long after the trip */
  driverDays: number
  /** Between two rides of one car: to clean it, fuel it and be on time (#1123) */
  rideGapMinutes: number
  /** How long a ride is taken to last when neither a road nor its product says */
  rideUnknownMinutes: number
  /** Whether what was typed about an incident is in the guest's copy of their data, and goes as they are forgotten */
  guestData: 'off' | 'on'
}

export const TRIP_DAY_RULES: RuleGroup<TripDayRules> = {
  key: 'trip_days',
  title: 'Trip days',
  intro: 'How often partners are asked again and who is called when nobody answers. When each starts is in System → Rules: R26 for partners, R27 for drivers.',
  applies: 'It applies from the next call or message. A call already going out keeps the times it began with.',
  appliesTo: 'The next call or message follows it. A call already going out keeps the times it began with.',
  fields: [
    { key: 'callMinutes', kind: 'number', label: 'Call the next person on duty after', help: 'When nobody has tapped I\'ve got it.', unit: 'minutes', min: 2, max: 60 },
    { key: 'callRounds', kind: 'number', label: 'Call everyone on duty, times', help: 'Then the attention addresses are told that nobody answered.', unit: 'count', min: 1, max: 10 },
    { key: 'chaseMinutes', kind: 'number', label: 'Ask a partner again after', unit: 'minutes', min: 15, max: 240 },
    { key: 'chaseTimes', kind: 'number', label: 'Ask again, times in all', unit: 'count', min: 1, max: 6 },
    { key: 'nights', kind: 'choice', label: 'Partners at night', help: 'Whoever is on duty is called at any hour.', options: [{ value: 'rest', label: 'Asked again in the morning' }, { value: 'any', label: 'Asked again at any hour' }] },
    { key: 'nightFrom', kind: 'number', label: 'Night starts at', unit: 'time', min: 18 * 60, max: 23 * 60 + 45, step: 15 },
    { key: 'nightTo', kind: 'number', label: '…and ends at', unit: 'time', min: 4 * 60, max: 9 * 60, step: 15 },
    { key: 'handMinutes', kind: 'number', label: 'Ask again by hand, at the soonest after', help: 'So two people on duty don\'t both write to a partner.', unit: 'minutes', min: 5, max: 120 },
    { key: 'standIns', kind: 'number', label: 'Partners to suggest in place of one that falls through', unit: 'count', min: 1, max: 10 },
    { key: 'hospitalKm', kind: 'number', label: 'A hospital counts as near a stop within', help: 'Further away, the page says so, and to ask 112 for the nearest.', unit: 'count', min: 5, max: 200 },
    { key: 'numberDays', kind: 'number', label: 'Ring the emergency numbers again after', unit: 'days', min: 7, max: 365 },
    { key: 'driverDays', kind: 'number', label: 'Keep a driver\'s details after the trip for', unit: 'days', min: 1, max: 365 },
    { key: 'rideGapMinutes', kind: 'number', label: 'A car is free again after a ride, plus', help: 'Counted from when it is back at its base.', unit: 'minutes', min: 0, max: 240 },
    { key: 'rideUnknownMinutes', kind: 'number', label: 'A ride with no distance or length takes', help: 'For working out when its car is free.', unit: 'minutes', min: 30, max: 1440 },
    { key: 'guestData', kind: 'choice', label: 'What we type about an incident, when a guest asks for their data or to be forgotten', help: 'Off, their copy leaves incidents out, and the words go the night after they are forgotten.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On: in their copy, cleared at once' }] }
  ],
  defaults: { callMinutes: 10, callRounds: 3, chaseMinutes: 60, chaseTimes: 3, nights: 'rest', nightFrom: 21 * 60, nightTo: 6 * 60, handMinutes: 10, standIns: 3, hospitalKm: 40, numberDays: 90, driverDays: 30, rideGapMinutes: 30, rideUnknownMinutes: 120, guestData: 'off' }
}
