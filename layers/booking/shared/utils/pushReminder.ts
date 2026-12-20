/**
 * Which push reminders a booking has due today (#246, D149). Pure, so the
 * rules are tested without a database. Days are Ghana days (GMT all year).
 *
 * - **trip:** a booked trip (not held, asked or ended), from two days (System →
 *   Reminders, #660) before
 *   the trip day until the day before. On the day itself the morning message
 *   (driver details, #43) does the job.
 * - **balance:** a confirmed booking with money left and a balance date, from
 *   two days before that date until the date itself.
 *
 * Each is keyed by the date it is about, so a trip or balance date that moves
 * is reminded again for the new date.
 */
import { cedis, ghanaDate } from './receipt'
import { REMINDER_RULES } from './reminderRules'

export type PushReminderKind = 'trip' | 'balance'

export interface ReminderBooking {
  code: string
  status: string
  onDate: string
  balanceDueDate: string | null
  totalPesewas: number | null
  /** Paid less refunded (bookingMoney's netPesewas) */
  netPesewas: number
  themeName: string
}


const BOOKED = new Set(['awaiting_partner', 'confirmed', 'balance_due', 'paid'])

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/** The reminders due today; `daysAhead` is System → Reminders' (#660, D271) */
export function remindersDue (b: ReminderBooking, today: string, daysAhead = REMINDER_RULES.defaults.pushDaysAhead): { kind: PushReminderKind, dueOn: string }[] {
  const out: { kind: PushReminderKind, dueOn: string }[] = []
  const toTrip = days(today, b.onDate)
  if (BOOKED.has(b.status) && toTrip >= 1 && toTrip <= daysAhead) out.push({ kind: 'trip', dueOn: b.onDate })
  const left = b.totalPesewas == null ? 0 : b.totalPesewas - b.netPesewas
  if ((b.status === 'confirmed' || b.status === 'balance_due') && b.balanceDueDate && left > 0) {
    const toBalance = days(today, b.balanceDueDate)
    if (toBalance >= 0 && toBalance <= daysAhead) out.push({ kind: 'balance', dueOn: b.balanceDueDate })
  }
  return out
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayName = (d: string) => `${WEEKDAYS[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${ghanaDate(d)}`

/**
 * What the push says. No guest name; the booking code and occasion only.
 * `link` is the booking page's signed link (a path on this site).
 */
export function reminderText (kind: PushReminderKind, b: ReminderBooking, today: string, link: string) {
  if (kind === 'trip') {
    const n = days(today, b.onDate)
    return {
      title: n === 1 ? `${b.themeName} is tomorrow` : `${b.themeName} is on ${dayName(b.onDate)}`,
      body: `Your day's plan, meeting time and directions are on your booking, ${b.code}.`,
      url: link,
      tag: `trip-${b.code}`
    }
  }
  const left = (b.totalPesewas ?? 0) - b.netPesewas
  const when = b.balanceDueDate === today ? 'today' : `by ${dayName(b.balanceDueDate!)}`
  return {
    title: `${cedis(left)} left to pay ${when}`,
    body: `Pay the rest for ${b.code} to keep your booking.`,
    url: link,
    tag: `balance-${b.code}`
  }
}
