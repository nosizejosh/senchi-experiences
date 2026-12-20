/**
 * Telling the host before a partner's check runs out (#518, D189), where
 * Home's card and the Partners tab (D167) only show it. Pure and unit-tested
 * (tests/unit/catalogue/check-reminders.test.ts). Each check is told twice:
 * once when it comes within 30 days of its last day (`warn`) and once on that
 * day (`day`); both spans are System → Reminders' (#660, D271). The partner, the check, the products that need it and the
 * stops booked after that day; never the document, its file name or the
 * staff note, which this module never receives.
 */
import type { CheckKind } from './trust'
import { REMINDER_RULES, type ReminderRules } from '../../../booking/shared/utils/reminderRules'

export type ReminderStage = 'warn' | 'day'

/** How early a check is told, and how late one that ran out still is (in case the job was down on the day itself) */
export type CheckTimings = Pick<ReminderRules, 'checkWarnDays' | 'checkCatchUpDays'>

/** What Home's card (checksDue) knows about a check that is out or running out */
export interface DueCheck {
  partnerId: string
  partnerName: string
  kind: CheckKind
  label: string
  /** The last day it covers, YYYY-MM-DD */
  expiresOn: string
  products: Array<{ id: string, name: string, status: string }>
  /** Booked stops after the day it runs out (D167) */
  stopsAfter: number
}

export interface Reminder {
  /** One per partner, kind, expiry day and stage: the same one never goes twice */
  key: string
  stage: ReminderStage
  check: DueCheck
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export const reminderKey = (stage: ReminderStage, c: Pick<DueCheck, 'partnerId' | 'kind' | 'expiresOn'>) => `${stage}:${c.partnerId}:${c.kind}:${c.expiresOn}`

/**
 * Which reminders a check has earned today (a day in Accra, YYYY-MM-DD):
 * `warn` from 30 days before its last day until that day; `day` from that
 * day until `checkCatchUpDays` after it. A check that ran out longer ago, or
 * one entered already out of date, is told by Home's card, not by email.
 */
export function remindersFor(c: DueCheck, today: string, t: CheckTimings = REMINDER_RULES.defaults): Reminder[] {
  const left = daysBetween(today, c.expiresOn)
  const out: Reminder[] = []
  if (left > 0 && left <= t.checkWarnDays) out.push({ key: reminderKey('warn', c), stage: 'warn', check: c })
  if (left <= 0 && left >= -t.checkCatchUpDays) out.push({ key: reminderKey('day', c), stage: 'day', check: c })
  return out
}

/** When it runs out, in words: "runs out today", "runs out in 12 days (on 2027-02-01)", "ran out on 2027-01-31" */
export function whenText(expiresOn: string, today: string): string {
  const left = daysBetween(today, expiresOn)
  if (left === 0) return 'runs out today'
  if (left < 0) return `ran out on ${expiresOn}`
  return `runs out in ${left} day${left === 1 ? '' : 's'} (on ${expiresOn})`
}

export interface ReminderLine { stage: ReminderStage, check: DueCheck }

/**
 * One email for a host: its untold reminders. The subject names the partner and the check when there is one;
 * each line says when, which products need it (a product comes off sale once a check it requires runs out,
 * D167) and the booked stops after that day.
 */
export function reminderMessage(host: { name: string, slug: string }, lines: ReminderLine[], base: string, today: string, warnDays = REMINDER_RULES.defaults.checkWarnDays) {
  const n = lines.length
  const first = lines[0]!
  const one = (l: ReminderLine) => `${l.check.partnerName}: ${l.check.label} ${whenText(l.check.expiresOn, today)}`
  const day = lines.some(l => l.stage === 'day' && l.check.expiresOn >= today)
  const late = lines.some(l => l.check.expiresOn < today)
  return {
    subject: n === 1
      ? `Senchi: ${one(first)}`
      : `Senchi: ${n} partner checks ${late ? 'ran out or run out soon' : day ? 'run out today or soon' : 'run out soon'} at ${host.name}`,
    text: [
      `${n === 1 ? 'A partner check' : 'These partner checks'} at ${host.name} ${n === 1 ? 'needs' : 'need'} renewing:`,
      '',
      ...lines.map((l) => {
        const products = l.check.products.length
          ? `Products that need it: ${l.check.products.map(p => `${p.name}${p.status === 'published' ? ' (on sale: it comes off sale when this runs out)' : ''}`).join(', ')}.`
          : 'No product needs it yet.'
        const stops = `${l.check.stopsAfter} booked stop${l.check.stopsAfter === 1 ? '' : 's'} after that day.`
        return `- ${one(l)}\n  ${products} ${stops}`
      }),
      '',
      `Partners and their checks: ${base}/admin/${host.slug}/catalogue`,
      `Home lists them too: ${base}/admin/${host.slug}`,
      '',
      `Each check is emailed twice: ${warnDays} days before it runs out, and on the day.`
    ].join('\n')
  }
}
