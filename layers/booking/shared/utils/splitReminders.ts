import { ghanaDate, ghs } from './receipt'

/**
 * Reminders to the people on a split booking who haven't paid (#102, D218).
 * Pure and unit-tested (`tests/unit/booking/split-reminders.test.ts`): which
 * round is due for a payer, and what it says. The server sends each round
 * once per payer and channel (`payer_reminder`), through the guest message
 * dispatcher and the outbox: SMS to the phone, the email as the copy where
 * there is one. WhatsApp joins the dispatcher with #43; nothing here changes.
 *
 * - `start`: just after the split, to every payer but the organiser who
 *   booked (payer 1, whose booking it is): their share (or deposit part)
 *   and the deadline.
 * - `last`: three hours before the deadline, to everyone with something due
 *   then, if their `start` went at least an hour before.
 * - `balance7`, `balance1`: a split paid by deposit (D192), once it is
 *   confirmed: a week and a day before the balance date, to each payer with
 *   the rest of their share to pay. Within a day only `balance1` goes.
 * - `nudge:<n>`: an organiser's Remind, at most once every six hours per payer.
 */

export type AutoRound = 'start' | 'last' | 'balance7' | 'balance1'
export type ReminderRound = AutoRound | `nudge:${number}`

/** Hours before the deadline for the last reminder */
export const LAST_HOURS = 3
/** The least time between a payer's first reminder and the last one */
export const LAST_AFTER_START_MINUTES = 60
/** The least time between two of an organiser's reminders to one payer */
export const NUDGE_GAP_HOURS = 6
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
 * already started for them (any channel), `startAt` when their `start` went.
 */
export function roundDue(b: SplitReminderBooking, p: SplitReminderPayer, sent: ReadonlySet<string>, startAt: Date | null, now: Date): AutoRound | null {
  if (!b.split || p.status !== 'due' || p.nowPesewas <= 0) return null
  if (COLLECTING.includes(b.status)) {
    if (!b.deadline || b.deadline.getTime() <= now.getTime()) return null
    const left = b.deadline.getTime() - now.getTime()
    // The organiser who booked (payer 1) knows: their first reminder is the last one
    if (!p.isOrganiser && !sent.has('start')) return 'start'
    const started = p.isOrganiser || (startAt != null && now.getTime() - startAt.getTime() >= LAST_AFTER_START_MINUTES * 60_000)
    if (!sent.has('last') && left <= LAST_HOURS * HOUR && started) return 'last'
    return null
  }
  if (b.pays === 'deposit' && ['confirmed', 'balance_due'].includes(b.status) && b.balanceDueDate) {
    const days = Math.round((Date.parse(`${b.balanceDueDate}T00:00:00Z`) - Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`)) / DAY)
    if (days < 0) return null
    if (days <= 1) return sent.has('balance1') ? null : 'balance1'
    if (days <= 7 && !sent.has('balance7')) return 'balance7'
  }
  return null
}

/** Whether an organiser may remind this payer now, given when the last reminder of theirs went; else when they can */
export function nudgeAllowed(lastNudgeAt: Date | null, now: Date): { ok: true } | { ok: false, at: Date } {
  if (!lastNudgeAt) return { ok: true }
  const at = new Date(lastNudgeAt.getTime() + NUDGE_GAP_HOURS * HOUR)
  return at.getTime() <= now.getTime() ? { ok: true } : { ok: false, at }
}

/** The next free nudge number from the rounds a payer has */
export const nextNudge = (rounds: Iterable<string>) => 1 + Math.max(0, ...[...rounds].filter(r => r.startsWith('nudge:')).map(r => Number(r.slice(6)) || 0))

export interface SplitReminderInput {
  round: ReminderRound
  appName: string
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
export function splitReminderMessage(r: SplitReminderInput): { subject: string, text: string, sms: string } {
  const what = r.deposit ? 'your deposit' : 'your share'
  const amount = ghs(r.amountPesewas)
  const trip = `the trip on ${tripDay(r.tripDate)} (${r.code})`
  const balance = r.round.startsWith('balance') || (r.round.startsWith('nudge:') && !!r.balance)
  const by = balance ? (r.balanceDueDate ? ghanaDate(r.balanceDueDate) : '') : (r.deadline ? byWhen(r.deadline) : '')
  const who = (r.organiserName ?? '').slice(0, 30) || 'The organiser'
  const hi = r.firstName ? `${r.firstName.slice(0, 30)}, ` : ''
  let lead: string
  let after = ''
  if (r.round === 'start') {
    lead = `the bill for ${trip} is split. ${cap(what)} is ${amount}, to pay by ${by}.`
    after = r.quote ? 'If a share is missing then, the quote ends and everyone who paid is refunded.' : 'If a share is missing then, the places go and everyone who paid is refunded.'
  }
  else if (r.round === 'last') {
    lead = `${LAST_HOURS} hours left: ${what}, ${amount}, for ${trip} is due by ${by}.`
    after = r.quote ? 'If a share is missing then, the quote ends and everyone who paid is refunded.' : 'If a share is missing then, the places go and everyone who paid is refunded.'
  }
  else if (r.round === 'balance7' || r.round === 'balance1') {
    lead = `the rest of your share for ${trip}, ${amount}, is due by ${by}.`
  }
  else {
    lead = `${who} asks you to pay ${balance ? 'the rest of your share' : what}, ${amount}, for ${trip} by ${by}.`
  }
  const sms = `${r.appName.slice(0, 30)}: ${hi}${lead} ${after ? `${after} ` : ''}Pay: ${r.link}`
  const subject = r.round === 'last'
    ? `${LAST_HOURS} hours left to pay ${what} for ${r.code}`
    : balance ? `The rest of your share for ${r.code} is due by ${by}` : `Please pay ${what} for ${r.code}`
  const text = [`${r.firstName ? `Hi ${r.firstName.slice(0, 30)},` : 'Hello,'}`, '', cap(lead), ...(after ? ['', after] : []), '', `Pay on the group's page, by mobile money or card: ${r.link}`, '', r.appName].join('\n')
  return { subject, text, sms }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
