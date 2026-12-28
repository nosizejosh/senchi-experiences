import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import type { ActivityKind } from './activity'

/**
 * How long the event log is kept (#1035, D425), as settings (D267): System →
 * Activity. Three classes, by an event's kind. The lowest a setting goes is
 * the law's floor, which the table's own trigger holds too, so no setting and
 * no code can delete sooner. What was written before a change keeps the period
 * it was written under, as guests' data does (D282).
 */
export const ACTIVITY_CLASSES = ['money', 'access', 'rest'] as const
export type ActivityClass = typeof ACTIVITY_CLASSES[number]
export const activityClass = (kind: ActivityKind): ActivityClass => kind === 'money' || kind === 'access' ? kind : 'rest'

/** Months: money by the Revenue Administration Act 2016 (Act 915), six years. The same three are in the trigger `activity_event_kept` */
export const ACTIVITY_FLOORS: Record<ActivityClass, number> = { money: 72, access: 12, rest: 24 }

export interface ActivityKeepRules {
  [k: string]: number | string
  moneyMonths: number
  accessMonths: number
  restMonths: number
  /** The same person looking at the same thing again within this long is one look */
  lookMinutes: number
}
export const ACTIVITY_KEEP_DEFAULTS: ActivityKeepRules = { moneyMonths: 84, accessMonths: 12, restMonths: 24, lookMinutes: 60 }
export const monthsKept = (r: ActivityKeepRules, c: ActivityClass) => ({ money: r.moneyMonths, access: r.accessMonths, rest: r.restMonths })[c]

export const ACTIVITY_KEEP_RULES: RuleGroup<ActivityKeepRules> = {
  key: 'activity',
  title: 'How long activity is kept',
  intro: 'What happened on the site, and who did it, is kept this long and then removed by itself, a day at a time. Nothing can be changed or removed before. No line names a guest.',
  appliesTo: 'What is written from now on follows them; what is there keeps its period.',
  applies: 'What is written from now on follows it; what is there keeps its period.',
  fields: [
    { key: 'moneyMonths', kind: 'number', label: 'Money: payments, refunds, payouts, gift cards and invoices', help: 'Ghana\'s tax law asks for six years, so never less than 72 months.', unit: 'months', min: ACTIVITY_FLOORS.money, max: 120 },
    { key: 'accessMonths', kind: 'number', label: 'Who looked: guests\' details and files opened, chats read, downloads', unit: 'months', min: ACTIVITY_FLOORS.access, max: 24 },
    { key: 'restMonths', kind: 'number', label: 'Everything else', unit: 'months', min: ACTIVITY_FLOORS.rest, max: 60 },
    { key: 'lookMinutes', kind: 'number', label: 'Looking at the same thing again counts as one look within', help: 'A download always counts.', unit: 'minutes', min: 5, max: 240 }
  ],
  defaults: ACTIVITY_KEEP_DEFAULTS
}

/** The first moment a day's events may go: `months` after that day was over. A month without that day goes on to the next, so never early */
export function goesOn(day: string, months: number): Date {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  d.setUTCMonth(d.getUTCMonth() + months)
  return d
}

/**
 * When the team is told that something jumped (#1036, D426), as settings
 * (D267): so many times a usual day, and never for fewer than the least. Told
 * once a day for each.
 */
export interface ActivityAlertRules {
  [k: string]: number | string
  times: number
  refundsLeast: number
  exportsLeast: number
  signInsLeast: number
  forgetsLeast: number
}
export const ACTIVITY_ALERT_DEFAULTS: ActivityAlertRules = { times: 3, refundsLeast: 5, exportsLeast: 20, signInsLeast: 20, forgetsLeast: 5 }
const least = (key: string, label: string, max: number) => ({ key, kind: 'number' as const, label, unit: 'count' as const, min: 1, max })

export const ACTIVITY_ALERT_RULES: RuleGroup<ActivityAlertRules> = {
  key: 'activity-alerts',
  title: 'When to tell us something jumped',
  intro: 'Every hour the site compares today, and the day before, with a usual day of the four weeks before. A jump is emailed to the attention addresses, and sent to the team\'s phones when they are set, once for each day.',
  inSentence: 'when to tell us something jumped',
  appliesTo: 'The next hour follows them.',
  applies: 'The next hour follows it.',
  fields: [
    { key: 'times', kind: 'number', label: 'A jump is this many times a usual day', unit: 'count', min: 2, max: 20 },
    least('refundsLeast', 'Refunds: never for fewer than, in a day', 100),
    least('exportsLeast', 'Downloads: never for fewer than, in a day', 500),
    least('signInsLeast', 'Failed sign-ins: never for fewer than, in a day', 1000),
    least('forgetsLeast', 'Guests forgotten on request: never for fewer than, in a day', 100)
  ],
  defaults: ACTIVITY_ALERT_DEFAULTS
}

export const JUMP_KINDS = ['refunds', 'exports', 'sign_ins', 'forgets'] as const
export type JumpKind = typeof JUMP_KINDS[number]
/** How many today make a jump: `times` a usual day, and at least the least */
export const jumpAt = (kind: JumpKind, usual: number, r: ActivityAlertRules) => Math.max({ refunds: r.refundsLeast, exports: r.exportsLeast, sign_ins: r.signInsLeast, forgets: r.forgetsLeast }[kind], Math.ceil(usual * r.times))
