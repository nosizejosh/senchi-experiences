/**
 * People around, the parts the server and the page share (#935, D384, D387).
 * Pure and unit-tested. A guest is never shown a list of people: what they
 * see is how many are up for something, from three people up, and the tables
 * others have opened.
 */

import { addDays } from '../../../catalogue/shared/utils/stayDates'

/** What you can be up for. A key is stored: never reuse one for something else */
export const UPS = [
  { key: 'lake-day', label: 'Lake day' },
  { key: 'early-hike', label: 'Early hike' },
  { key: 'dinner-out', label: 'Dinner out' },
  { key: 'live-music', label: 'Live music' },
  { key: 'board-games', label: 'Board games' }
] as const
export type UpKey = typeof UPS[number]['key']
export const isUp = (k: unknown): k is UpKey => UPS.some(u => u.key === k)

/**
 * The fewest people a number is ever shown for (D384). One or two would say
 * who; System → Planner can ask for more, never for fewer.
 */
export const COUNT_FLOOR = 3
/** How many are up for it, or null when that would point at someone. Never counts the one asking */
export const shownCount = (others: number, from: number): number | null => others >= Math.max(COUNT_FLOOR, from) ? others : null

/** What a guest says yes to in the dialog (Josh, 26 December). New words need a new version */
export const ADULT_WORDS = 'I\'m 18 or over, and this is my booking.'
export const ADULT_VERSION = '2026-12-26'

/** Bookings that are paid for and still to come or on */
export const AROUND_STATUSES = new Set(['confirmed', 'balance_due', 'paid'])

/** The trip's days, and the days others can see someone */
export function daysSeen(trip: { onDate: string, nights: number | null }, daysBefore: number) {
  const until = addDays(trip.onDate, trip.nights ?? 0)
  return { from: addDays(trip.onDate, -daysBefore), first: trip.onDate, until }
}
export const meets = (a: { first: string, until: string }, b: { first: string, until: string }) => a.first <= b.until && b.first <= a.until

/** A first name, two at most (Nana Ama): no numbers, links, handles or addresses */
export function aroundName(raw: unknown): string | null {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : ''
  return s.length <= 30 && /^\p{L}[\p{L}\p{M}'’-]*( \p{L}[\p{L}\p{M}'’-]*)?$/u.test(s) ? s : null
}
/** The first name on the booking, to start from */
export const firstOf = (contactName: string) => aroundName(contactName.trim().split(/\s+/)[0]) ?? ''

/** What a stop is most likely for; whoever opens the table can change it */
export function upFor(stop: { kind: string, label: string }): UpKey {
  if (stop.kind === 'meal') return 'dinner-out'
  if (/\b(walk|hike|hiking|climb|trail)/i.test(stop.label)) return 'early-hike'
  if (/\b(music|drum|band|highlife|concert)/i.test(stop.label)) return 'live-music'
  return 'lake-day'
}

/** What can be a table: a partner's thing at a set time, that each person books and pays for themselves */
export interface TableStop { kind: string, priceBasis: string, minGuests: number, supplierId: string | null, hostId: string, /** Its partner is where this trip sleeps too */ staysThere: boolean, published: boolean, startTime: string, pricePesewas: number | null }
/**
 * The host's own things never can, nor those of a partner whose room is on
 * the same trip: a dinner where you sleep says which door. Nor can a boat hired whole, or a thing sold to two or more: nobody could book one seat.
 */
export const canBeTable = (s: TableStop) => s.published && s.supplierId !== null && s.supplierId !== s.hostId && !s.staysThere && s.priceBasis === 'per_person' && s.minGuests <= 1 && ['experience', 'meal', 'day_pass'].includes(s.kind) && /^\d\d:\d\d$/.test(s.startTime) && s.pricePesewas !== null

/** Its own people see it until its day ends: someone running late still needs where to meet */
export const notOver = (s: { onDate: string }, now: number) => s.onDate >= new Date(now).toISOString().slice(0, 10)

/** How many people, not bookings: one with several trips is one, and never the one asking */
export const otherPeople = (keys: string[], mine: string) => new Set(keys.filter(k => k !== mine)).size

/* ----- What a table says before the yes (D388) ----- */

/**
 * Before the yes a stranger reads the kind of thing, the day, the part of the
 * day and about what it costs. The name, the partner, the time and the price
 * come together after it: with few partners, any one of them says where
 * someone will be, and when.
 */
export type DayPart = 'morning' | 'afternoon' | 'evening'
export const dayPart = (time: string): DayPart => time < '12:00' ? 'morning' : time < '17:00' ? 'afternoon' : 'evening'
const PART_STARTS: Record<DayPart, string> = { morning: '00:00', afternoon: '12:00', evening: '17:00' }
/**
 * Still time to ask and to book, with the partner's notice. Counted from the
 * start of its part of the day: a table that went at 07:30 the day before
 * would say it is at 07:30.
 */
export const stillTime = (s: { onDate: string, startTime: string, noticeHours: number | null }, now: number) => Date.parse(`${s.onDate}T${PART_STARTS[dayPart(s.startTime)]}:00Z`) - (s.noticeHours ?? 0) * 3_600_000 > now
/** To the nearest GH₵20: an exact price is on the partner's page, and would name it */
export const ABOUT_PESEWAS = 2000
export const aboutPesewas = (pesewas: number) => Math.max(ABOUT_PESEWAS, Math.round(pesewas / ABOUT_PESEWAS) * ABOUT_PESEWAS)
