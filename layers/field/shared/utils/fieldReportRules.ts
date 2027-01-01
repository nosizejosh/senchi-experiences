/**
 * Field reports' and check-ins' settings (#1108, D267, D495, D496): 82Brands'
 * own, in System → Scouts. Who has which kind is beside it
 * (`fieldReportOwners()`), since its choices are people.
 */
import type { ChoiceField, RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { PLATFORM_OWNER } from '../../../rules/shared/utils/rulebook'
import { REPORT_KINDS, ROUTED_KINDS } from './fieldReports'

export interface FieldReportRules {
  [k: string]: number | string
  open: 'on' | 'off'
  /** Somebody answers within this long of it reaching us, by how urgent it is */
  safetyMinutes: number
  nowMinutes: number
  todayMinutes: number
  laterHours: number
  /** Reports one scout can send in a day; a safety report always goes */
  aDay: number
  /** What a check-in offers as the time back */
  backBy: number
  /** Not checked out this long after it: whoever is on duty is called */
  graceMinutes: number
  /** Where a scout was, and the number to ring them on, are deleted after this long */
  locationDays: number
  /** What was typed and the photo go this long after a report is closed */
  wordsMonths: number
  /** Each Monday the Supply desk sorts the week's reports about partners and the site (#1328, D540) */
  weekly: 'off' | 'on'
}

export const FIELD_REPORT_RULES: RuleGroup<FieldReportRules> = {
  key: 'field-reports',
  title: 'Field reports and check-ins',
  intro: 'Scouts report a problem from the field and check in each day they are out. A safety report, and a scout who hasn\'t checked out, call whoever is on duty.',
  noun: 'field reports and check-ins',
  applies: 'Scouts\' phones follow the next time they have signal. A report keeps the time it was given, and a scout who is out is still looked for.',
  appliesTo: 'Scouts\' phones follow the next time they have signal. A report keeps the time it was given.',
  fields: [
    { key: 'open', kind: 'choice', label: 'Field reports and check-ins', help: 'Set the duty roster in Trip days first: with nobody on it, calls go to the attention addresses.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'safetyMinutes', kind: 'number', label: 'A safety report is answered within', help: 'Whoever is on duty is called the moment it arrives, whatever this says.', unit: 'minutes', min: 5, max: 60 },
    { key: 'nowMinutes', kind: 'number', label: '"Right now" is answered within', help: 'Past it, whoever is on duty is called.', unit: 'minutes', min: 10, max: 240 },
    { key: 'todayMinutes', kind: 'number', label: '"Today" is answered within', help: 'Past it, whoever has it and the attention addresses are emailed.', unit: 'minutes', min: 60, max: 720 },
    { key: 'laterHours', kind: 'number', label: '"When you can" is answered within', unit: 'hours', min: 12, max: 168 },
    { key: 'aDay', kind: 'number', label: 'Reports one scout can send in a day', help: 'A safety report always goes.', unit: 'count', min: 5, max: 200 },
    { key: 'backBy', kind: 'number', label: 'A check-in offers to be back by', help: 'The scout can choose another time.', unit: 'time', min: 12 * 60, max: 22 * 60, step: 15 },
    { key: 'graceMinutes', kind: 'number', label: 'Not checked out: call whoever is on duty after', help: 'From the time they said, or from when their check-in reached us if that is later.', unit: 'minutes', min: 5, max: 180 },
    { key: 'locationDays', kind: 'number', label: 'Delete where a scout was after', help: 'The place, where they said they were going and the number to ring them on.', unit: 'days', min: 1, max: 90 },
    { key: 'wordsMonths', kind: 'number', label: 'Delete what was written, and the photo, after a report is closed by', help: 'What kind it was and how long it took stay.', unit: 'months', min: 1, max: 24 },
    { key: 'weekly', kind: 'choice', label: 'Sort the week\'s reports by what they are about', help: 'Each Monday the Supply desk (AI) puts reports about partners and the site that go together in groups, for a sys-admin to read. Guests\' and safety reports never go to it. It needs the Supply desk on, in System → AI desks.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] }
  ],
  defaults: { open: 'off', safetyMinutes: 15, nowMinutes: 30, todayMinutes: 240, laterHours: 48, aDay: 30, backBy: 18 * 60, graceMinutes: 30, locationDays: 30, wordsMonths: 12, weekly: 'off' },
  cross: s => s.nowMinutes > s.todayMinutes ? '"Right now" can\'t take longer than "Today".' : s.todayMinutes > s.laterHours * 60 ? '"Today" can\'t take longer than "When you can".' : null
}

/** Whoever is on duty that day, rather than one person */
export const REPORT_DUTY = 'duty'

/** Who has which kind: whoever is on duty, the platform's owner or another sys-admin. Safety isn't here: it is always whoever is on duty, and no setting changes it (D193) */
export function fieldReportOwners(people: Array<{ id: string, name: string }>, platformOwner: string): RuleGroup {
  const options: ChoiceField['options'] = [{ value: REPORT_DUTY, label: 'Whoever is on duty' }, { value: PLATFORM_OWNER, label: `${platformOwner} (the platform's owner)` }, ...people.map(p => ({ value: p.id, label: p.name }))]
  return {
    key: 'field-report-owners',
    title: 'Who has which field reports',
    inSentence: 'who has which field reports',
    intro: 'They are told when one arrives.',
    applies: 'It applies at once, to the open ones too.',
    appliesTo: 'It applies at once, to the open ones too.',
    fields: ROUTED_KINDS.map(k => ({ key: k, kind: 'choice' as const, label: REPORT_KINDS[k].label, options })),
    defaults: { guest: REPORT_DUTY, partner: PLATFORM_OWNER, site: PLATFORM_OWNER }
  }
}
