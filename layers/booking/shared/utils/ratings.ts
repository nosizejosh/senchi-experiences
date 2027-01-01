/**
 * Ratings from guests who went (#742, D334). A booking's guest rates each
 * stop on the booking page once the trip is over; a product's page and its
 * structured data show the average only once enough bookings have rated it.
 * Pure and unit-tested (tests/unit/booking/ratings.test.ts); the database
 * side is `server/utils/ratings.ts`.
 *
 * - One rating a booking for each stop, by whoever holds the booking's link;
 *   nobody else can rate, so every one is from a trip that happened.
 * - Stars are in the average guests see only with several other bookings'
 *   (#1202, D523): one at a time, a look before a trip and one after would say
 *   what its guest gave. The host sees each at once. Words wait until a person at the
 *   host has read them, and never show a name, a date or a booking.
 * - A host can't leave out a low rating: only 82Brands can, with a reason,
 *   for one that isn't a real guest's.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { addDaysIso } from '../../../catalogue/shared/utils/quote'

export interface RatingRules {
  [k: string]: number | string
  /** Bookings that must have rated a product before its page, a list or its partner's page shows anything */
  minRatings: number
  /** Bookings that haven't counted yet and move what guests see together (#1202) */
  moveBy: number
  /** Days after the trip a guest can rate it, and change their mind */
  openDays: number
  /** Days it stays open after How was it? goes, however long after the trip that is (#904) */
  askedDays: number
  /** Guests' own words a product's page shows, newest first; 0 for none */
  wordsShown: number
}

export const RATING_RULES: RuleGroup<RatingRules> = {
  key: 'ratings',
  title: 'Ratings from guests',
  inSentence: 'ratings from guests',
  intro: 'After a trip the booking page asks How was it?, on the day set for that in System → Reminders, and not at all when that is off or after a funeral weekend. Stars count for guests once several have come in; words show once the host has read them.',
  applies: 'It applies to every product\'s page, the lists, partners\' pages and the public API at once.',
  fields: [
    { key: 'minRatings', kind: 'number', label: 'Ratings a product needs before guests see them', help: 'Fewer could point to one guest, and say little. Never under 3.', unit: 'count', min: 3, max: 50 },
    { key: 'moveBy', kind: 'number', label: 'New ratings before those figures move', help: 'They move together, and so do stars changed since, so a look before a trip and one after doesn\'t say what its guest gave. Never under 3.', unit: 'count', min: 3, max: 10 },
    { key: 'openDays', kind: 'number', label: 'A guest can rate a trip for', help: 'After it ends. They can change their rating until then.', unit: 'days', min: 7, max: 60 },
    { key: 'askedDays', kind: 'number', label: '…and for at least this long after How was it? goes', help: 'So its button finds the stars. Matters only when it goes late (System → Reminders) and rating closes early. Read from both settings as they are now.', unit: 'days', min: 3, max: 14 },
    { key: 'wordsShown', kind: 'number', label: 'Guests\' words on a product\'s page, at most', help: 'Newest first; 0 shows only the stars.', unit: 'count', min: 0, max: 12 }
  ],
  defaults: { minRatings: 5, moveBy: 3, openDays: 30, askedDays: 7, wordsShown: 6 }
}

export const MAX_WORDS = 400

/** Where a guest's words are: none given, waiting to be read, on the page, or kept off it */
export type WordsState = 'none' | 'waiting' | 'shown' | 'private'

/** Why words stay off the page: never because the rating is low */
export const PRIVATE_REASONS = {
  names_someone: 'Names someone, or could tell people who it was',
  abusive: 'Abusive or unlawful',
  not_about_it: 'Not about this experience'
} as const
export type PrivateReason = keyof typeof PRIVATE_REASONS

/** Bookings whose trip went ahead: the same as How was it? is sent to */
export const WENT = ['confirmed', 'balance_due', 'paid', 'completed'] as const
/** A stop that never ran for them isn't theirs to rate */
export const NOT_TAKEN = ['cancelled', 'declined'] as const

/** The trip's last day: the day they leave, or a stop's own day if later */
export const lastDayOf = (b: { onDate: string, nights: number | null }, lineDates: string[]) => [addDaysIso(b.onDate, b.nights ?? 0), ...lineDates].sort().at(-1)!

/**
 * Whether a trip can be rated today, and until when. `ask` and `askDays` are
 * How was it?'s own settings, so the page asks when the message would, and
 * stays open `askedDays` after it even where `openDays` ends sooner (#904).
 */
export function ratingWindow(o: { status: string, lastDay: string, today: string, ask: boolean, askDays: number, openDays: number, askedDays: number }): { open: boolean, until: string } {
  const until = addDaysIso(o.lastDay, Math.max(o.openDays, o.askDays + o.askedDays))
  return { open: o.ask && (WENT as readonly string[]).includes(o.status) && o.today >= addDaysIso(o.lastDay, o.askDays) && o.today <= until, until }
}

export interface RatingSummary {
  /** One decimal: 4.6 */
  average: number
  count: number
  /** Words a person has read, newest first; no name, date or stars beside them */
  words: string[]
}

/** A product's rating where there is no room for words: a list, a partner's page, the public API (#774, D464) */
export type RatingBrief = Pick<RatingSummary, 'average' | 'count'>
/** The stars a product was given, added up, and by how many bookings */
export interface StarTotal { stars: number, count: number }

/** How a product's ratings stand, those left out not among them: how many there are, and how many of them guests' figures have */
export interface RatingStanding { total: number, shown: number }
/**
 * How many more new ratings until what guests see moves (#1202, D523); 0:
 * now. The first time is when enough have rated it, all of them together.
 * Changed stars move with them and never count towards it: one guest who
 * changes theirs again and again would otherwise bring out the next one's.
 */
export const ratingsToMove = (s: RatingStanding, r: Pick<RatingRules, 'minRatings' | 'moveBy'>): number =>
  Math.max(0, s.shown ? Math.max(r.moveBy - (s.total - s.shown), s.shown < r.minRatings ? r.minRatings - s.total : 0) : r.minRatings - s.total)

/** The average and the number, or null until enough have rated it */
export const ratingBrief = (t: StarTotal | null | undefined, r: Pick<RatingRules, 'minRatings'>): RatingBrief | null =>
  t && t.count >= Math.max(1, r.minRatings) ? { average: Math.round(t.stars / t.count * 10) / 10, count: t.count } : null

/**
 * A partner's rating (#774, D464), from what its products on sale show
 * already and nothing else: each one's average as it is shown, counted by how
 * many gave it. So it never says more about one guest than those pages do: a
 * product too few have rated isn't in it, and nor is what rounding took off.
 */
export function partnerRating(shown: Array<RatingBrief | null | undefined>): RatingBrief | null {
  const list = shown.filter((b): b is RatingBrief => !!b)
  const count = list.reduce((n, b) => n + b.count, 0)
  return count ? { average: Math.round(list.reduce((n, b) => n + b.average * b.count, 0) / count * 10) / 10, count } : null
}

/** What a product's page may show: null until enough have rated it. `rows` newest first, those left out already gone; `shownStars` is what each counts for there */
export function ratingSummary(rows: Array<{ shownStars: number | null, words: string | null, wordsState: string }>, r: Pick<RatingRules, 'minRatings' | 'wordsShown'>): RatingSummary | null {
  const counted = rows.flatMap(x => x.shownStars ?? [])
  const brief = ratingBrief({ stars: counted.reduce((n, x) => n + x, 0), count: counted.length }, r)
  return brief && {
    ...brief,
    words: rows.filter(x => x.wordsState === 'shown' && x.words).map(x => x.words!).slice(0, r.wordsShown)
  }
}

/** Tidied words: one line of plain text, or null for none */
export const cleanWords = (w: string | null | undefined): string | null => (w ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_WORDS) || null

/** The words' state after the guest saves: the same words keep theirs, new ones wait to be read */
export function wordsStateAfter(was: { words: string | null, state: WordsState } | null, words: string | null): WordsState {
  if (!words) return 'none'
  return was && was.words === words ? was.state : 'waiting'
}

/** Whether words have a name from the booking in them, for whoever reads them to see: a hint, never a decision */
export function namesGuest(words: string | null, contactName: string | null): boolean {
  if (!words || !contactName) return false
  const said = new Set(words.toLowerCase().split(/[^\p{L}\p{M}'-]+/u))
  return contactName.toLowerCase().split(/[^\p{L}\p{M}'-]+/u).some(n => n.length > 2 && said.has(n))
}

export const starsWords = (n: number) => `${n} ${n === 1 ? 'star' : 'stars'}`
