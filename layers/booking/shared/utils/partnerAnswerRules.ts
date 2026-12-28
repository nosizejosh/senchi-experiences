/**
 * When partners answer an ask (#658, D8, D267, D271): a host rule with a
 * platform default. System → Bookings sets the platform's; a host's owner
 * may set its own in Settings → Booking rules. The default is D8's: 4 hours
 * between 07:00 and 20:00, otherwise by 10:00 the next morning. An ask keeps
 * the window it was made under: its deadline is stored on the line
 * (`booking_line.partner_due_at`) when it is asked.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface PartnerAnswerRules {
  [k: string]: number | string
  /** Partners start answering at this hour (Accra, GMT all year) */
  openHour: number
  /** …and stop at this hour */
  closeHour: number
  /** Hours a partner has to answer an ask made in the day */
  answerHours: number
  /** An ask that can't be answered in the day waits until this hour the next morning */
  nextMorningHour: number
}

/** D8's window, the default */
export const PARTNER_ANSWER_DEFAULTS: PartnerAnswerRules = { openHour: 7, closeHour: 20, answerHours: 4, nextMorningHour: 10 }

/**
 * The least and most hours a partner can be given to answer, here and in its
 * own agreement (#677, D280). Written here, not read from the group below: a
 * guest page uses this file's words, and reading the group as the file loads
 * makes the browser download all its labels (#1166).
 */
export const PARTNER_HOURS_MIN = 1
export const PARTNER_HOURS_MAX = 12

export const PARTNER_ANSWER_RULES: RuleGroup<PartnerAnswerRules> = {
  key: 'partner-answers',
  title: 'Partner answers',
  intro: 'How long a partner has to say yes or no to a stop it confirms itself. No answer in time is a no: the guest gets every pesewa back. An ask keeps the time it was given; new asks follow these.',
  hostOwned: true,
  fields: [
    { key: 'openHour', kind: 'number', label: 'Partners answer from', unit: 'clock', min: 5, max: 12 },
    { key: 'closeHour', kind: 'number', label: '…until', unit: 'clock', min: 16, max: 23 },
    { key: 'answerHours', kind: 'number', label: 'Time to answer an ask made in the day', help: 'An ask whose time would run past the closing hour waits for the next morning.', unit: 'hours', min: PARTNER_HOURS_MIN, max: PARTNER_HOURS_MAX },
    { key: 'nextMorningHour', kind: 'number', label: 'Otherwise, answered by this hour the next morning', help: 'For asks made at night, or too late in the day.', unit: 'clock', min: 7, max: 14 }
  ],
  defaults: PARTNER_ANSWER_DEFAULTS,
  cross: s => s.nextMorningHour <= s.openHour
    ? 'The next morning\'s answer must come after partners start answering.'
    : s.answerHours > s.closeHour - s.openHour ? 'The time to answer must fit between the opening and closing hours.' : null
}

/** The most hours that fit in the host's day, as the host's own must (D271) */
export const partnerHoursMax = (host: PartnerAnswerRules) => Math.min(PARTNER_HOURS_MAX, host.closeHour - host.openHour)

/**
 * One partner's own hours (#677, D280), from its agreement: they replace the
 * host's `answerHours` for that partner's asks and nothing else. The hours
 * partners answer in and the next morning's hour stay the host's.
 */
export const partnerWindow = (host: PartnerAnswerRules, ownHours: number | null | undefined): PartnerAnswerRules =>
  ownHours == null ? host : { ...host, answerHours: ownHours }

/** "7am", "8pm", "12pm": an hour as the guest pages say it */
export function hourWords(h: number): string {
  if (h === 0) return 'midnight'
  if (h === 12) return '12pm'
  return h < 12 ? `${h}am` : `${h - 12}pm`
}

/** "within 4 hours between 7am and 8pm, otherwise by 10am the next day" */
export const answerWindowWords = (w: PartnerAnswerRules) => `within ${w.answerHours} ${w.answerHours === 1 ? 'hour' : 'hours'} between ${hourWords(w.openHour)} and ${hourWords(w.closeHour)}, otherwise by ${hourWords(w.nextMorningHour)} the next day`
