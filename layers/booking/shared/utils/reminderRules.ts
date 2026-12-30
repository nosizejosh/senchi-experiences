/**
 * Reminders and alerts as settings (#660, D267, D274): System → Reminders.
 * The trip on the day's timings are beside them (`liveDayRules.ts`).
 * Each default is the value the code had, so nothing changes until a
 * sys-admin changes it. They time messages and alerts, not what anyone
 * agreed to, so each applies from the next run: a reminder already sent
 * stays sent, and nothing is snapshotted on a booking (D274).
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface ReminderRules {
  [k: string]: number | string
  /** Push reminders go this many days before the trip and a balance's day (#246, D149) */
  pushDaysAhead: number
  /** …only between these times of day, Ghana time (minutes after midnight; the hourly job sends on the hour) */
  pushFrom: number
  pushUntil: number
  /** A split payer's last reminder, this many hours before the deadline (#102, D218) */
  splitLastHours: number
  /** …but only this long after their first one */
  splitLastAfterStartMinutes: number
  /** A split paid by deposit: its payers are reminded of the rest this many days before the balance date (#1000, D461) */
  splitBalanceFirstDays: number
  /** …and once more this many days before */
  splitBalanceLastDays: number
  /** An organiser's Remind reaches one payer at most once in this many hours */
  splitNudgeGapHours: number
  /** A partner's check (licence, insurance) counts as running out this many days before its last day, and the host is emailed (D167, D189) */
  checkWarnDays: number
  /** A check that ran out is still emailed this many days late, in case the job was down on the day */
  checkCatchUpDays: number
  /** A bookable occasion's missing bundle item is emailed again after this many days (D265) */
  themeBundleAgainDays: number
  /** A company is reminded of a booking on credit this many days before it falls due (#633, D286); 0 for never */
  companyBeforeDays: number
  /** …and this many days after, while money is left; 0 for never */
  companyAfterDays: number
  /** …from this time of day, Ghana time (minutes after midnight) */
  companyFrom: number
  /** …and still up to this many days late */
  companyCatchUpDays: number
}

/** Each setting's default, kept apart from the group so a guest page that needs one carries only these (#1174) */
export const REMINDER_DEFAULTS: ReminderRules = { pushDaysAhead: 2, pushFrom: 480, pushUntil: 1200, splitLastHours: 3, splitLastAfterStartMinutes: 60, splitBalanceFirstDays: 7, splitBalanceLastDays: 1, splitNudgeGapHours: 6, checkWarnDays: 30, checkCatchUpDays: 3, themeBundleAgainDays: 3, companyBeforeDays: 7, companyAfterDays: 1, companyFrom: 480, companyCatchUpDays: 3 }

export const REMINDER_RULES: RuleGroup<ReminderRules> = {
  key: 'reminders',
  title: 'Reminders and alerts',
  intro: 'When reminders go to guests, payers and companies on credit, and when the host and sys-admins are told about partners\' checks and occasions missing a bundle item. A change applies from the next run; reminders already sent stay sent.',
  fields: [
    { key: 'pushDaysAhead', kind: 'number', label: 'Push reminders: days before the trip and a balance\'s day', help: 'For guests who turned on Remind me on this phone.', unit: 'days', min: 1, max: 7 },
    { key: 'pushFrom', kind: 'number', label: 'Push reminders go from', unit: 'time', min: 360, max: 600, step: 60 },
    { key: 'pushUntil', kind: 'number', label: '…until before', help: 'A reminder due outside these hours waits for the next morning.', unit: 'time', min: 1080, max: 1320, step: 60 },
    { key: 'splitLastHours', kind: 'number', label: 'A split payer\'s last reminder, before the deadline', unit: 'hours', min: 1, max: 12 },
    { key: 'splitLastAfterStartMinutes', kind: 'number', label: '…at least this long after their first', help: 'So someone added late doesn\'t get two texts at once.', unit: 'minutes', min: 15, max: 180 },
    { key: 'splitBalanceFirstDays', kind: 'number', label: 'A split payer is reminded of the rest of their share, before the balance date', help: 'When a split is paid by deposit, or a move left something to pay. Again for the new date when a booking moves.', unit: 'days', min: 3, max: 14 },
    { key: 'splitBalanceLastDays', kind: 'number', label: '…and once more', unit: 'days', min: 1, max: 2 },
    { key: 'splitNudgeGapHours', kind: 'number', label: 'An organiser can remind one payer once in', unit: 'hours', min: 1, max: 24 },
    { key: 'checkWarnDays', kind: 'number', label: 'A partner\'s check counts as running out', help: 'Days before its last day: the host is emailed, and it shows as running out.', unit: 'days', min: 7, max: 90 },
    { key: 'checkCatchUpDays', kind: 'number', label: 'A check that ran out is still emailed up to', help: 'Days late, in case the job was down on the day.', unit: 'days', min: 1, max: 7 },
    { key: 'themeBundleAgainDays', kind: 'number', label: 'An occasion\'s missing bundle item is emailed again after', help: 'Once only, if it is still not on sale.', unit: 'days', min: 1, max: 14 },
    { key: 'companyBeforeDays', kind: 'number', label: 'A company with a booking on credit is reminded, before the due day', help: 'Its invoice again, to its billing email, once, while money is left. 0 for never.', unit: 'days', min: 0, max: 30 },
    { key: 'companyAfterDays', kind: 'number', label: '…and after the due day', help: 'Once, while money is left. 0 for never.', unit: 'days', min: 0, max: 14 },
    { key: 'companyFrom', kind: 'number', label: '…from this time of day', unit: 'time', min: 0, max: 720, step: 60 },
    { key: 'companyCatchUpDays', kind: 'number', label: '…the one after the due day still up to this many days late', help: 'In case the job was down, or the billing email was added late. The one before can go until the day before the due day.', unit: 'days', min: 1, max: 7 }
  ],
  defaults: REMINDER_DEFAULTS
}
