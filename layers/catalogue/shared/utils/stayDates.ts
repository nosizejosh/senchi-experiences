/**
 * Dates for the Stays door (#196): the tap answers to "When are you coming?"
 * and how a stay's dates read. All dates are YYYY-MM-DD in Ghana time, which
 * is UTC all year. The earliest arrival is tomorrow (partners need notice).
 */
import { formatDate } from './intlFormat'
const DAY = 86_400_000
const iso = (d: Date) => d.toISOString().slice(0, 10)
const at = (s: string) => new Date(`${s}T00:00:00Z`)
export const addDays = (s: string, n: number) => iso(new Date(at(s).getTime() + n * DAY))

/** The first date on or after `from` that falls on `weekday` (0 = Sunday … 6 = Saturday) */
export function nextWeekday(from: string, weekday: number): string {
  const d = at(from)
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1)
  return iso(d)
}

/**
 * The weekday a plan starts on when the guest hasn't chosen a day (#167, D187),
 * 0 = Sunday … 6 = Saturday. An occasion that says what its days are starts on one:
 * business trips are "midweek nights" (Tuesday), the romantic and funeral weekends
 * are two nights (Friday to Sunday). Every other occasion starts on Saturday. Keyed
 * by the occasion's slug; the tests fail a slug that isn't a seeded occasion.
 */
export const OCCASION_START_DAY: Record<string, number> = { 'business-trip': 2, 'romantic-weekend': 5, 'funeral-weekend': 5 }
export const startDayOf = (slug?: string): number => OCCASION_START_DAY[slug ?? ''] ?? 6

/** The planner's first date for an occasion: its start day on or after three days from today (partners need notice) */
export const defaultStartDate = (slug: string | undefined, today: string): string => nextWeekday(addDays(today, 3), startDayOf(slug))

export type WhenChoice = 'this-weekend' | 'next-weekend' | 'midweek'

/** Arrival dates for the tap answers, from today: this weekend's Saturday, the one after, the next Tuesday */
export function arrivalFor(choice: WhenChoice, today: string): string {
  const tomorrow = addDays(today, 1)
  const saturday = nextWeekday(tomorrow, 6)
  if (choice === 'this-weekend') return saturday
  if (choice === 'next-weekend') return addDays(saturday, 7)
  return nextWeekday(tomorrow, 2)
}

/** "Sat 5 to Sun 6 Dec", or "Sat 26 Dec to Mon 4 Jan" across months */
export function stayRange(arrival: string, nights: number): string {
  const leave = addDays(arrival, nights)
  const a = at(arrival)
  const b = at(leave)
  const day = (d: Date) => formatDate(d, { weekday: 'short', day: 'numeric', timeZone: 'UTC' })
  const month = (d: Date) => formatDate(d, { month: 'short', timeZone: 'UTC' })
  return a.getUTCMonth() === b.getUTCMonth() ? `${day(a)} to ${day(b)} ${month(b)}` : `${day(a)} ${month(a)} to ${day(b)} ${month(b)}`
}
