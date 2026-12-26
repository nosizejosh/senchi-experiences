/**
 * When and who (#827, D352): the quick answers and the two-tap range, as
 * plain dates (the guest's own words are `stayWords.ts`). Pure and unit-tested
 * (tests/unit/catalogue/stay-nights.test.ts); the sheet draws them and
 * `GET /api/stays/nights` prices them. A night is the date it starts on, so
 * Friday to Sunday is the nights of Friday and Saturday.
 */
import { formatDate } from './intlFormat'
import { addDays, nextWeekday } from './stayDates'
import type { StayWho } from './stayWho'

/** The most nights a stay is asked for, as `GET /api/stays` takes */
export const STAY_NIGHTS_MOST = 14

export interface StayRange { date: string, nights: number }
export type WhenWho = StayRange & StayWho

const weekdayOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay()
export const rangeKey = (r: StayRange) => `${r.date}:${r.nights}`

/** The longest run of nights in a row: a host's Friday, Saturday and Tuesday is a weekend of Friday and Saturday */
export function nightRun(nights: number[]): { start: number, nights: number } {
  const has = new Set(nights)
  let best = { start: 5, nights: 0 }
  for (let s = 0; s < 7; s++) {
    // Only where a run starts, so Sunday in Friday to Sunday isn't a run of its own
    if (!has.has(s) || (has.has((s + 6) % 7) && has.size < 7)) continue
    let n = 1
    while (n < 7 && has.has((s + n) % 7)) n++
    if (n > best.nights) best = { start: s, nights: n }
  }
  return best.nights ? best : { start: 5, nights: 2 }
}

/** The first run of these nights still to come from `from`: one already under way counts from today, with the nights it has left */
function firstRun(from: string, run: { start: number, nights: number }): StayRange & { whole: string } {
  const into = (weekdayOf(from) - run.start + 7) % 7
  if (into < run.nights) return { date: from, nights: run.nights - into, whole: addDays(from, -into) }
  const date = nextWeekday(from, run.start)
  return { date, nights: run.nights, whole: date }
}

export interface QuickAnswer { key: 'this-weekend' | 'next-weekend' | 'midweek', title: string, options: StayRange[] }

/** This weekend, next weekend and a midweek escape, each with its ways to stay; answers past the last day are left out */
export function quickAnswers(o: { earliest: string, latest: string, weekend: number[], midweek: number[] }): QuickAnswer[] {
  const run = nightRun(o.weekend)
  // All of it, or its last night alone
  const ways = (r: StayRange): StayRange[] => r.nights > 1 ? [{ date: r.date, nights: r.nights }, { date: addDays(r.date, r.nights - 1), nights: 1 }] : [{ date: r.date, nights: 1 }]
  const first = firstRun(o.earliest, run)
  const mid = nightRun(o.midweek)
  const midDate = nextWeekday(o.earliest, mid.start)
  const answers: QuickAnswer[] = [
    { key: 'this-weekend', title: 'This weekend', options: ways(first) },
    { key: 'next-weekend', title: 'Next weekend', options: ways({ date: addDays(first.whole, 7), nights: run.nights }) },
    { key: 'midweek', title: 'Midweek escape', options: [{ date: midDate, nights: mid.nights }] }
  ]
  return answers.map(a => ({ ...a, options: a.options.filter(r => r.date <= o.latest) })).filter(a => a.options.length)
}

/** This weekend and those after it, whole, for Cheapest weekend to compare */
export function weekendsAhead(o: { earliest: string, latest: string, weekend: number[], weeks: number }): StayRange[] {
  const run = nightRun(o.weekend)
  const first = firstRun(o.earliest, run)
  // A weekend with a night gone already is cheaper for being shorter: it doesn't count
  const start = first.nights === run.nights ? first.whole : addDays(first.whole, 7)
  return Array.from({ length: o.weeks }, (_, i) => ({ date: addDays(start, i * 7), nights: run.nights })).filter(r => r.date <= o.latest)
}

/** The cheapest of the weekends, the soonest first; null when they all cost the same or fewer than two have a price */
export function cheapestOf<T extends StayRange & { pricePesewas: number | null }>(weekends: T[]): T | null {
  const priced = weekends.filter(w => w.pricePesewas != null)
  if (priced.length < 2) return null
  const low = Math.min(...priced.map(w => w.pricePesewas!))
  return priced.every(w => w.pricePesewas === low) ? null : priced.find(w => w.pricePesewas === low)!
}

const words = (d: string, o: Intl.DateTimeFormatOptions) => formatDate(new Date(`${d}T00:00:00Z`), { ...o, timeZone: 'UTC' })
export const stayDay = (d: string) => words(d, { weekday: 'short', day: 'numeric' })
const monthWords = (d: string) => words(d, { month: 'short' })

/** "Fri 25 → Sun 27 Dec"; with `to` for screen readers and sentences: "Fri 25 to Sun 27 Dec" */
export function rangeWords(r: StayRange, between = '→'): string {
  const leave = addDays(r.date, r.nights)
  const same = r.date.slice(0, 7) === leave.slice(0, 7)
  return `${stayDay(r.date)}${same ? '' : ` ${monthWords(r.date)}`} ${between} ${stayDay(leave)} ${monthWords(leave)}`
}
/** "Fri to Sun" */
export const weekdayWords = (r: StayRange) => `${words(r.date, { weekday: 'short' })} to ${words(addDays(r.date, r.nights), { weekday: 'short' })}`
/** "1 Jan": the first of a month in the calendar, which names no month otherwise */
export const monthDay = (d: string) => words(d, { day: 'numeric', month: 'short' })
export const nightsBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
/** The Monday of a day's week */
export const weekStart = (d: string) => addDays(d, -((weekdayOf(d) + 6) % 7))
export const nightsCount = (n: number) => `${n} ${n === 1 ? 'night' : 'nights'}`
/** The nights, from an address; null when they are missing or can't be booked */
export function stayRangeFrom(q: { date?: unknown, nights?: unknown }, o: { earliest: string, latest: string }): StayRange | null {
  if (typeof q.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(q.date) || Number.isNaN(Date.parse(`${q.date}T00:00:00Z`)) || q.date < o.earliest || q.date > o.latest) return null
  const n = typeof q.nights === 'string' && /^\d{1,2}$/.test(q.nights) ? Number(q.nights) : 1
  return { date: q.date, nights: Math.min(Math.max(n, 1), STAY_NIGHTS_MOST) }
}

/**
 * Nights whose first day can no longer be booked (#863): a page open past midnight, or past the hour same-day
 * bookings close. The same number of nights from the first day there is, with what to tell the guest; null when they still stand
 */
export function movedOn(r: StayRange, earliest: string): { range: StayRange, note: string } | null {
  if (r.date >= earliest) return null
  const range = { date: earliest, nights: r.nights }
  return { range, note: `${stayDay(r.date)} can't be booked any more, so your nights now start on ${stayDay(earliest)}.` }
}

/* The calendar */

/** Why nothing can be booked: `adults`, every stay asked about is for adults only and there are children (#866) */
export type NoNight = 'taken' | 'closed' | 'small' | 'adults'

/** One night as `GET /api/stays/nights` answers it */
export interface NightOffer {
  date: string
  /** Something can be booked for this night alone, whatever its fewest nights */
  free: boolean
  /** The lowest price for the group that night; null with nothing free, or a price to confirm */
  pricePesewas: number | null
  /** Why nothing is free */
  why?: NoNight
  /** The fewest nights for an arrival that day, and the peak dates that ask for them */
  minNights: number
  peakMin?: string
  /** The peak dates the night is in, when it takes the peak price */
  peak?: string
}

/** One range, as the same address prices it */
/** A room put together with others (#867), and how many of it */
export interface RoomTogether { slug: string, name: string, rooms: number }
/** "F5a", or "2 × Family room" */
export const roomName = (t: Pick<RoomTogether, 'name' | 'rooms'>) => t.rooms > 1 ? `${t.rooms} × ${t.name}` : t.name

export interface RangeOffer extends StayRange {
  /** The lowest price for the whole range, on one stay free every night, or on rooms put together when no one stay fits */
  pricePesewas: number | null
  free: boolean
  why?: NoNight | 'too_short'
  /** With too_short: the nights it takes */
  minNights?: number
  /** Rooms the cheapest takes for the group, and how many they sleep; only when it's more than one */
  rooms?: number
  sleeps?: number
  /** No one stay fits: the rooms of one place put together, which the price is for (#867) */
  together?: RoomTogether[]
  /** One of those rooms confirms on request */
  onRequest?: true
}

const fullDay = (d: string) => words(d, { weekday: 'long' })
export const nightWhy = (n: Pick<NightOffer, 'date' | 'why'>, one: boolean): string =>
  n.why === 'small' ? (one ? 'It\'s too small for all of you.' : 'Nothing here sleeps all of you.')
    : n.why === 'adults' ? (one ? 'It\'s for adults only.' : 'Every stay here is for adults only.')
      : `${stayDay(n.date)} ${n.why === 'closed' ? 'isn\'t open' : 'is taken'}.`

/** "At least 2 nights when you arrive on a Friday", or "… over Easter" for peak dates */
export const minWords = (n: Pick<NightOffer, 'date' | 'minNights' | 'peakMin'>) => n.peakMin ? `At least ${nightsCount(n.minNights)} over ${n.peakMin}.` : `At least ${nightsCount(n.minNights)} when you arrive on a ${fullDay(n.date)}.`

export interface Picking { arrive: string, leave: string | null }

/**
 * A tap on the calendar. The first sets the day you arrive, the second the
 * day you leave; a third starts again. A night that can't be booked says why
 * and changes nothing, but a taken night is still a day you can leave on:
 * you're gone before it starts.
 */
export function tapDay(now: Picking, day: string, nights: Map<string, NightOffer>, one = false): { picking: Picking, note: string | null } {
  const at = nights.get(day)
  if (now.leave || day <= now.arrive) {
    if (!at?.free) {
      if (!at) return { picking: now, note: null }
      if (at.why === 'small' || at.why === 'adults') return { picking: now, note: nightWhy(at, one) }
      const all = [...nights.values()].filter(n => n.free).map(n => n.date)
      const before = all.filter(d => d < day).at(-1)
      const after = all.find(d => d > day)
      const near = [before, after].filter((d): d is string => !!d).map(stayDay)
      return { picking: now, note: `${nightWhy(at, one)}${near.length ? ` The nearest free ${near.length > 1 ? 'nights are' : 'night is'} ${near.join(' and ')}.` : ''}` }
    }
    return { picking: { arrive: day, leave: null }, note: at.minNights > 1 ? minWords(at) : null }
  }
  const count = nightsBetween(now.arrive, day)
  if (count > STAY_NIGHTS_MOST) return { picking: now, note: `I book up to ${STAY_NIGHTS_MOST} nights at a time.` }
  for (let i = 0; i < count; i++) {
    const n = nights.get(addDays(now.arrive, i))
    if (n && !n.free) return { picking: now, note: `${nightWhy(n, one)} Leave by then, or arrive after it.` }
  }
  const first = nights.get(now.arrive)
  if (first && count < first.minNights) return { picking: now, note: minWords(first) }
  return { picking: { arrive: now.arrive, leave: day }, note: null }
}
