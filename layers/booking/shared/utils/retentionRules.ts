/**
 * How long guests', testers' and approached businesses' data is kept, as
 * settings (#664, D267, D282; businesses #1139, D442): System → Guests and data. Each defaults to its value as built
 * (D134, D160, D210, D251, D65). Forward only, both ways: what was given
 * before a change keeps the period it was given under (`eraAt()`), so a
 * shorter period never deletes early what a guest was promised, and a longer
 * one never keeps old data past what the notice said. The privacy notice
 * says the numbers in `PRIVACY_QUOTES`, and a change to one of them is a new
 * version of the notice (`privacyVersion()`).
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { PLACE_COMPANY_IDS, type PlaceCompanyId } from '../../../catalogue/shared/utils/places'
import { PRIVACY_VERSION, versionFor } from '../../../themes/shared/utils/wording'

export interface RetentionRules {
  [k: string]: number | string
  /** Guests' name, phone and email, after their last trip or sign-up (D134) */
  guestMonths: number
  /** A group's album, after the trip's last day (D210) */
  albumMonths: number
  /** A shared plan's people and comments, after the trip's last day (D160) */
  planDays: number
  /** A booking's link and its trip card work this long after the trip (T4, D66) */
  linkDays: number
  /** …and a booking's link for at least this long from when it is sent */
  linkMinDays: number
  /** The AI helper's conversations, after the last message (D239, D251) */
  conciergeDays: number
  /** A tester's screenshot never sent with a report (D65) */
  evidenceUnusedDays: number
  /** …and one sent, after its report is reviewed */
  evidenceReviewedDays: number
  /** A business a scout found that hasn't said no, after the last anyone did with it (#1139) */
  prospectMonths: number
  /** …and one that said no */
  prospectNoMonths: number
}

export const RETENTION_DEFAULTS: RetentionRules = { guestMonths: 24, albumMonths: 13, planDays: 60, linkDays: 60, linkMinDays: 14, conciergeDays: 30, evidenceUnusedDays: 2, evidenceReviewedDays: 60, prospectMonths: 12, prospectNoMonths: 6 }

export const RETENTION_RULES: RuleGroup<RetentionRules> = {
  key: 'retention',
  title: 'How long data is kept',
  intro: 'How long the site keeps guests\', testers\' and approached businesses\' data before it removes it by itself, for good. What was given before a change keeps the period it was given under; new bookings, sign-ups, plans, conversations and prospects follow these.',
  applies: 'New bookings, sign-ups, plans, conversations, screenshots and prospects follow it; what was given before keeps its period.',
  reviewNote: 'The privacy notice says these numbers (all but testers\' screenshots): saving publishes a new version of it. What a shorter period removes can\'t be brought back.',
  fields: [
    { key: 'guestMonths', kind: 'number', label: 'Guests\' names, phones and emails, after their last trip or sign-up', help: 'Removed on the 1st of the next month. Bookings and payments stay without them. Gift cards\' contacts go this long after the card\'s use-by date.', unit: 'months', min: 12, max: 36 },
    { key: 'albumMonths', kind: 'number', label: 'A group\'s album, after the trip', help: 'At least 13, so the first anniversary\'s note finds it and there is a month to save everything. Then every photo is deleted.', unit: 'months', min: 13, max: 24 },
    { key: 'planDays', kind: 'number', label: 'A shared plan\'s names, numbers and comments, after the trip', unit: 'days', min: 30, max: 180 },
    { key: 'linkDays', kind: 'number', label: 'A booking\'s link and trip card work after the trip', help: 'A link already sent keeps the end it was made with.', unit: 'days', min: 30, max: 180 },
    { key: 'linkMinDays', kind: 'number', label: 'A booking\'s link works for at least', help: 'From when it is sent, however long ago the trip was.', unit: 'days', min: 7, max: 60 },
    { key: 'conciergeDays', kind: 'number', label: 'The AI helper\'s conversations, after the last message', help: 'One from WhatsApp is kept 30 days at most, and never longer than its chat there.', unit: 'days', min: 7, max: 60 },
    { key: 'evidenceUnusedDays', kind: 'number', label: 'A tester\'s screenshot not sent with a report', unit: 'days', min: 1, max: 14 },
    { key: 'evidenceReviewedDays', kind: 'number', label: 'A tester\'s screenshots, after the report is reviewed', unit: 'days', min: 30, max: 180 },
    { key: 'prospectMonths', kind: 'number', label: 'A business a scout found, after the last visit or change', help: 'Then its contact, notes, pack and photos, papers included, are deleted that night. Move what you need of one that joined to the partner first.', unit: 'months', min: 3, max: 24 },
    { key: 'prospectNoMonths', kind: 'number', label: 'A business that said no to a scout, after the last visit or change', unit: 'months', min: 1, max: 12 }
  ],
  defaults: RETENTION_DEFAULTS
}

/** What the privacy notice says: a change to one of these is a new version of it (D133, D282) */
export const PRIVACY_QUOTES = ['guestMonths', 'albumMonths', 'planDays', 'linkDays', 'linkMinDays', 'conciergeDays', 'prospectMonths', 'prospectNoMonths'] as const
export type PrivacyPeriods = Record<typeof PRIVACY_QUOTES[number], number>
export const privacyPeriods = (r: RetentionRules): PrivacyPeriods => Object.fromEntries(PRIVACY_QUOTES.map(k => [k, r[k]])) as PrivacyPeriods
/** Said by the notice since #1139: in its fingerprint only once changed, so a version from before still names the periods it said */
const SAID_LATER = ['prospectMonths', 'prospectNoMonths']
/**
 * The notice's version while these are the periods and `company` is who places
 * are looked up with (`PlacesNow.company`): PRIVACY_VERSION at the defaults and
 * with our own list, else with the periods' fingerprint, then the company
 * (`…-google`, #1270, D468), since the notice names it. Server code asks
 * `privacyVersionNow()`.
 */
export function privacyVersion(r: RetentionRules, company: PlaceCompanyId | null = null): string {
  const says = Object.entries(privacyPeriods(r)).filter(([k, v]) => !SAID_LATER.includes(k) || v !== RETENTION_DEFAULTS[k])
  return versionFor(PRIVACY_VERSION, Object.fromEntries(says), privacyPeriods(RETENTION_DEFAULTS)) + (company ? `-${company}` : '')
}

/** The words' fingerprint, the periods' when they weren't the defaults, and the map company when there was one */
export const PRIVACY_VERSION_SHAPE = new RegExp(`^privacy-\\d{4}-\\d{2}-\\d{2}-[0-9a-f]{8}(-[0-9a-f]{8})?(?:-(?:${PLACE_COMPANY_IDS.join('|')}))?$`)

/** "24 months", "1 day" */
export const periodWords = (n: number, unit: 'month' | 'day') => `${n} ${unit}${n === 1 ? '' : 's'}`

/**
 * The periods the notice named `version` said, from the periods there have
 * been; null when it isn't one of them (a sign-up from before versions). The
 * words' own fingerprint and the map company don't matter: only the periods'
 * fingerprint does.
 */
export function periodsOfVersion(eras: Array<{ rules: RetentionRules }>, version: string | null): RetentionRules | null {
  const own = PRIVACY_VERSION_SHAPE.exec(version ?? '')
  if (!own) return null
  return eras.find(e => privacyVersion(e.rules).slice(PRIVACY_VERSION.length) === (own[1] ?? ''))?.rules ?? null
}
