/**
 * The trip on the day's timings as settings (#660, D267, D274): System →
 * Reminders, beside the reminders. Defaults are the values D204 to D206 were
 * built with. Kept apart from `reminderRules.ts` because the guest's Live day
 * card loads it; the server sends the values now with the live view, so a
 * page open on the day follows a change when it next asks.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface LiveDayRules {
  [k: string]: number | string
  /** A pick-up is late when no Here or Picked up tap has come this many minutes after its time (D205) */
  lateMinutes: number
  /** A phone this close to the meeting place counts as arrived (D206) */
  nearMetres: number
  /** The live day ends this many hours after the last stop started, if nobody tapped Back (D204) */
  endHours: number
  /** 'on': a pick-up with a driver entered shows their own name, number and car, on the day's page and in the morning message (#1289); 'off': the partner's number */
  drivers: string
}

export const LIVE_DAY_RULES: RuleGroup<LiveDayRules> = {
  key: 'live_day',
  title: 'The trip on the day',
  intro: 'What the guest\'s Now card counts as late, near and over (D204 to D206). Pages open on the day pick up a change when they next ask the server, within a minute.',
  fields: [
    { key: 'lateMinutes', kind: 'number', label: 'A pick-up shows as late after', help: 'When the driver hasn\'t tapped Here or Picked up.', unit: 'minutes', min: 5, max: 60 },
    { key: 'nearMetres', kind: 'number', label: 'A phone this close to the meeting place has arrived', help: 'Tell me when I arrive checks the guest in; the position stays on the phone.', unit: 'metres', min: 100, max: 2000, step: 50 },
    { key: 'endHours', kind: 'number', label: 'The day ends this long after the last stop starts', help: 'Unless the partner taps Back or Picked up first.', unit: 'hours', min: 1, max: 12 },
    { key: 'drivers', kind: 'choice', label: 'Guests see their driver\'s own number', help: 'For a driver typed in, in the two hours before the pick-up: on their booking page, and in the morning message when that goes then. Until then, and until a driver is entered, the partner\'s number. A car chosen from an owner\'s list always shows with its driver in those two hours.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On, when known' }] }
  ],
  defaults: { lateMinutes: 15, nearMetres: 300, endHours: 3, drivers: 'off' }
}
