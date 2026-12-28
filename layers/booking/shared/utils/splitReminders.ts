import { cedis, ghanaDate, ghs } from './receipt'
import { REMINDER_RULES, type ReminderRules } from './reminderRules'
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'
import { brandLead, brandSignOff } from '../../../themes/shared/utils/siteBrand'

/**
 * Reminders to the people on a split booking who haven't paid (#102, D218).
 * Pure and unit-tested (`tests/unit/booking/split-reminders.test.ts`): which
 * round is due for a payer, and what it says. The server sends each round
 * once per payer and channel (`payer_reminder`), through the guest message
 * dispatcher and the outbox: SMS to the phone, the email as the copy where
 * there is one, and WhatsApp first while it is on (#43).
 *
 * - `start`: just after the split, to every payer but the organiser who
 *   booked (payer 1, whose booking it is): their share (or deposit part)
 *   and the deadline.
 * - `last`: three hours before the deadline, to everyone with something due
 *   then, if their `start` went at least an hour before (both System →
 *   Reminders, #660, D274).
 * - `balance7`, `balance1`: a split paid by deposit (D192), once it is
 *   confirmed, or one a move to a dearer day left with something to pay (#965): two reminders before the balance date, to each payer with
 *   the rest of their share to pay: 7 days and 1 day by default (System →
 *   Reminders; the names stay). Once the last is due only it goes.
 *   Kept with the balance date it is about (`balance7:2027-01-08`), so a
 *   booking moved since is reminded for its new one (#1000, D461).
 * - `nudge:<n>`: an organiser's Remind, at most once every six hours per payer
 *   (System → Reminders).
 */

export type AutoRound = 'start' | 'last' | `balance7:${string}` | `balance1:${string}`
/** The last two are rows kept before the date was (#1000): only ever tried again */
export type ReminderRound = AutoRound | `nudge:${number}` | 'balance7' | 'balance1'

/** The balance date a round is about; null for the others, and for one kept before the date was (#1000) */
export const roundDate = (round: string): string | null => /^balance[17]:(\d{4}-\d{2}-\d{2})$/.exec(round)?.[1] ?? null

/**
 * The rounds that count for the booking as it stands, from a payer's rows:
 * a balance reminder only for the date the balance is due now (#1000, D461).
 * One kept before the date was has none: the first went up to a week before
 * its day and the last up to a day before, so each counts for a balance date
 * that near to when it went, and for no other. `kept` is the row's own name:
 * trying a refused one again goes by it, so the channel that had it isn't sent it twice.
 */
export function roundsForNow<T extends { round: string, createdAt: Date }>(rows: T[], balanceDueDate: string | null): Array<T & { kept: string }> {
  return rows.flatMap((row) => {
    const r = { ...row, kept: row.round }
    if (!r.round.startsWith('balance')) return [r]
    if (!balanceDueDate) return []
    const about = roundDate(r.round)
    if (about) return about === balanceDueDate ? [r] : []
    const days = daysBetween(r.createdAt.toISOString().slice(0, 10), balanceDueDate)
    return days >= 0 && days <= (r.round === 'balance1' ? 1 : 7) ? [{ ...r, round: `${r.round}:${balanceDueDate}` }] : []
  })
}
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)

/** The timings System → Reminders sets (#660, D274): the last reminder's hours before the deadline and least time after the first, the days before a balance date its two reminders go (#1000), and the gap between an organiser's reminders */
export type SplitTimings = Pick<ReminderRules, 'splitLastHours' | 'splitLastAfterStartMinutes' | 'splitNudgeGapHours' | 'splitBalanceFirstDays' | 'splitBalanceLastDays'>
const TIMINGS: SplitTimings = REMINDER_RULES.defaults
/** The booking statuses whose shares are collected before a deadline: a held booking, or a quote (#534, D221) */
export const COLLECTING = ['awaiting_payment', 'quoted']

const HOUR = 3_600_000
const DAY = 24 * HOUR

export interface SplitReminderBooking {
  status: string
  split: string | null
  /** The split's deadline (the hold's expiry while collecting) */
  deadline: Date | null
  /** all at once, or by deposit (D192) */
  pays: 'full' | 'deposit'
  balanceDueDate: string | null
}

export interface SplitReminderPayer {
  number: number
  isOrganiser: boolean
  status: string
  /** What the payer is asked for now (`splitDue()`), 0 when nothing */
  nowPesewas: number
}

/**
 * The automatic round due for one payer now, or null. `sent` is the rounds
 * already started for them (any channel, `roundsForNow()`), `startAt` when their `start` went.
 */
export function roundDue(b: SplitReminderBooking, p: SplitReminderPayer, sent: ReadonlySet<string>, startAt: Date | null, now: Date, t: SplitTimings = TIMINGS): AutoRound | null {
  if (!b.split || p.status !== 'due' || p.nowPesewas <= 0) return null
  if (COLLECTING.includes(b.status)) {
    if (!b.deadline || b.deadline.getTime() <= now.getTime()) return null
    const left = b.deadline.getTime() - now.getTime()
    // The organiser who booked (payer 1) knows: their first reminder is the last one
    if (!p.isOrganiser && !sent.has('start')) return 'start'
    const started = p.isOrganiser || (startAt != null && now.getTime() - startAt.getTime() >= t.splitLastAfterStartMinutes * 60_000)
    if (!sent.has('last') && left <= t.splitLastHours * HOUR && started) return 'last'
    return null
  }
  if (b.pays === 'deposit' && ['confirmed', 'balance_due'].includes(b.status) && b.balanceDueDate) {
    const days = daysBetween(now.toISOString().slice(0, 10), b.balanceDueDate)
    if (days < 0) return null
    const [first, last] = [`balance7:${b.balanceDueDate}`, `balance1:${b.balanceDueDate}`] as const
    if (days <= t.splitBalanceLastDays) return sent.has(last) ? null : last
    if (days <= t.splitBalanceFirstDays && !sent.has(first)) return first
  }
  return null
}

/** Whether an organiser may remind this payer now, given when the last reminder of theirs went; else when they can */
export function nudgeAllowed(lastNudgeAt: Date | null, now: Date, t: Pick<SplitTimings, 'splitNudgeGapHours'> = TIMINGS): { ok: true } | { ok: false, at: Date } {
  if (!lastNudgeAt) return { ok: true }
  const at = new Date(lastNudgeAt.getTime() + t.splitNudgeGapHours * HOUR)
  return at.getTime() <= now.getTime() ? { ok: true } : { ok: false, at }
}

/** The next free nudge number from the rounds a payer has */
export const nextNudge = (rounds: Iterable<string>) => 1 + Math.max(0, ...[...rounds].filter(r => r.startsWith('nudge:')).map(r => Number(r.slice(6)) || 0))

/**
 * What became of one reminder: `reached`, a channel has it, may have it, or
 * the outbox held it (D88); `unreachable`, there is no way to this payer, or
 * WhatsApp refused the number and nothing stood in for it; `refused`, every
 * channel with a way to them said no for now, so nothing went (#928, D399).
 * `again`: the dispatcher asked for another try, so a WhatsApp that failed was
 * told to wait, not that the number isn't on it.
 */
export type ReminderGot = 'reached' | 'unreachable' | 'refused'

export function reminderGot(outcomes: Partial<Record<'whatsapp' | 'sms' | 'email', string>>, again = false): ReminderGot {
  const tried = Object.entries(outcomes).filter(([, o]) => o !== 'skipped')
  if (tried.some(([, o]) => ['sent', 'unclear', 'held', 'sending'].includes(o))) return 'reached'
  return tried.some(([c, o]) => o === 'failed' && (c !== 'whatsapp' || again)) ? 'refused' : 'unreachable'
}

export interface SplitReminderInput {
  round: ReminderRound
  brand: BrandNames
  /** The payer's first name, and the organiser's (who split it or asks) */
  firstName: string | null
  organiserName: string | null
  /** The booking code and the trip's first day */
  code: string
  tripDate: string
  /** What they are asked for now */
  amountPesewas: number
  /** Their deposit part, not the whole share */
  deposit: boolean
  /** The split's deadline, or the balance date for the balance rounds */
  deadline: Date | null
  balanceDueDate: string | null
  /** The group page */
  link: string
  /** A split quote (#534): nothing is held, the quote ends */
  quote?: boolean
  /** An organiser's reminder once a deposit split is confirmed: for the rest of the share, by the balance date */
  balance?: boolean
  /** The last reminder's hours before the deadline, as System → Reminders had it when sent (default 3) */
  lastHours?: number
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** 14:00 Fri 2 Jan, Ghana time (GMT all year) */
export function byWhen(d: Date): string {
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} ${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}
const tripDay = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`)
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}

/**
 * What a reminder says, as an SMS (plain characters, about two parts with
 * the link) and an email. First names only; never another payer's name or
 * amount, never a number or address.
 */
export function splitReminderMessage(r: SplitReminderInput): { subject: string, text: string, sms: string, whatsapp: { trip: string, amount: string, by: string, note: string } } {
  const what = r.deposit ? 'your deposit' : 'your share'
  const amount = ghs(r.amountPesewas)
  const trip = `the trip on ${tripDay(r.tripDate)} (${r.code})`
  const balance = r.round.startsWith('balance') || (r.round.startsWith('nudge:') && !!r.balance)
  const by = balance ? ghanaDate(r.balanceDueDate ?? r.tripDate) : (r.deadline ? byWhen(r.deadline) : '')
  const who = (r.organiserName ?? '').slice(0, 30) || 'The organiser'
  const hi = r.firstName ? `${r.firstName.slice(0, 30)}, ` : ''
  let lead: string
  let after = ''
  if (r.round === 'start') {
    lead = `the bill for ${trip} is split. ${cap(what)} is ${amount}, to pay by ${by}.`
    after = r.quote ? 'If a share is missing then, the quote ends and everyone who paid is refunded.' : 'If a share is missing then, the places go and everyone who paid is refunded.'
  }
  else if (r.round === 'last') {
    lead = `${hoursWords(r.lastHours ?? TIMINGS.splitLastHours)} left: ${what}, ${amount}, for ${trip} is due by ${by}.`
    after = r.quote ? 'If a share is missing then, the quote ends and everyone who paid is refunded.' : 'If a share is missing then, the places go and everyone who paid is refunded.'
  }
  else if (r.round.startsWith('balance')) {
    lead = `the rest of your share for ${trip}, ${amount}, is due by ${by}.`
  }
  else {
    lead = `${who} asks you to pay ${balance ? 'the rest of your share' : what}, ${amount}, for ${trip} by ${by}.`
  }
  const sms = `${brandLead(r.brand)}: ${hi}${lead} ${after ? `${after} ` : ''}Pay: ${r.link}`
  const subject = r.round === 'last'
    ? `${hoursWords(r.lastHours ?? TIMINGS.splitLastHours)} left to pay ${what} for ${r.code}`
    : balance ? `The rest of your share for ${r.code} is due by ${by}` : `Please pay ${what} for ${r.code}`
  const text = [`${r.firstName ? `Hi ${r.firstName.slice(0, 30)},` : 'Hello,'}`, '', cap(lead), ...(after ? ['', after] : []), '', `Pay on the group's page, by mobile money or card: ${r.link}`, '', brandSignOff(r.brand)].join('\n')
  // WhatsApp's template says the rest (#43): the last hours, who asks, or what happens if a share is missing
  const note = r.round === 'last' ? `${hoursWords(r.lastHours ?? TIMINGS.splitLastHours)} left. ${after}` : r.round.startsWith('nudge:') ? `${who} asks you to pay it.` : after || 'It keeps your place on the trip.'
  return { subject, text, sms, whatsapp: { trip: `${tripDay(r.tripDate)} (${r.code})`, amount: cedis(r.amountPesewas), by, note } }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const hoursWords = (n: number) => `${n} ${n === 1 ? 'hour' : 'hours'}`
