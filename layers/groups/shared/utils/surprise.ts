/**
 * Surprise mode (#134, D180): the rules the group page, the guest of
 * honour's page (/s/<code>) and the server share. Pure functions, unit-tested
 * in tests/unit/groups/surprise.test.ts.
 *
 * Ghana keeps GMT all year, so a stop's Ghana time is its UTC time.
 */
import type { GroupSurprise } from '../../../../server/database/schema/group'
import { cleanFirstName } from './groupPlan'
import { GROUP_RULES } from './groupRules'

export type { GroupSurprise }

export const SURPRISE_TEASE_MAX = 120
export const SURPRISE_WEAR_MAX = 60
export const SURPRISE_CLUE_MAX = 80

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/

/** One line of an organiser's words: single spaces, trimmed, within `max`; null when empty or too long */
export function surpriseLine(raw: unknown, max: number): string | null {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (!s || s.length > max) return null
  return s
}

export interface SurpriseInput {
  forName?: unknown
  tease?: unknown
  wear?: unknown
  showDate?: unknown
  showPickup?: unknown
  reveal?: unknown
  revealTime?: unknown
}

/**
 * The organisers' settings, checked. Keeps what was opened and the clues
 * from before (`was`). Answers the settings or the sentence to show.
 */
export function checkSurprise(input: SurpriseInput, was: GroupSurprise | null): GroupSurprise | string {
  const forName = cleanFirstName(input.forName)
  if (!forName) return 'Give their first name (up to 30 letters).'
  const tease = surpriseLine(input.tease, SURPRISE_TEASE_MAX)
  if (!tease) return `Write what they'll see, up to ${SURPRISE_TEASE_MAX} characters.`
  const wear = input.wear == null || String(input.wear).trim() === '' ? undefined : surpriseLine(input.wear, SURPRISE_WEAR_MAX)
  if (wear === null) return `What to wear: up to ${SURPRISE_WEAR_MAX} characters.`
  const reveal = input.reveal === 'all' ? 'all' : input.reveal == null || input.reveal === 'each' ? 'each' : null
  if (!reveal) return 'Choose how the day is revealed.'
  let revealTime: string | undefined
  if (reveal === 'all' && input.revealTime != null && input.revealTime !== '') {
    if (!CLOCK.test(String(input.revealTime))) return 'Give the reveal time as HH:MM.'
    revealTime = String(input.revealTime)
  }
  return {
    forName,
    tease,
    ...(wear ? { wear } : {}),
    showDate: input.showDate !== false,
    showPickup: input.showPickup !== false,
    reveal,
    ...(revealTime ? { revealTime } : {}),
    opened: was?.opened ?? [],
    clues: was?.clues ?? {}
  }
}

/** A clue for one sealed stop; '' takes it away. Answers the new clues or the sentence to show */
export function setClue(clues: Record<string, string>, stop: string, raw: unknown): Record<string, string> | string {
  const next = { ...clues }
  if (String(raw ?? '').trim() === '') {
    delete next[stop]
    return next
  }
  const clue = surpriseLine(raw, SURPRISE_CLUE_MAX)
  if (!clue) return `A clue is up to ${SURPRISE_CLUE_MAX} characters.`
  next[stop] = clue
  return next
}

/** When a stop on `date` at `time` (HH:MM, Ghana time) opens for the guest of honour: `openBefore` minutes before (reveal `each`; System → Groups and split payment, 30 by default, #662, D276) */
export function surpriseOpensAt(s: GroupSurprise, date: string, time: string, firstDate: string, openBefore = GROUP_RULES.defaults.surpriseOpenBeforeMinutes): string | null {
  if (s.reveal === 'all') return s.revealTime ? `${firstDate}T${s.revealTime}:00.000Z` : null
  const t = CLOCK.test(time) ? time : '00:00'
  return new Date(Date.parse(`${date}T${t}:00Z`) - openBefore * 60_000).toISOString()
}

const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

export interface SurpriseStopIn { product: string, time: string, date: string, label: string, place: string | null }
export type SurpriseStop =
  | { open: true, time: string, date: string, label: string, place: string | null }
  | { open: false, opensAt: string | null, clue: string | null }

export interface SurpriseView {
  forName: string
  tease: string
  wear: string | null
  /** Only when the organisers let it show */
  date: string | null
  pickup: string | null
  /** For the countdown: the first day at the pick-up time, or midnight; only when the date shows */
  startsAt: string | null
  /** The trip's first day has come (Ghana time): the stops are listed */
  onTheDay: boolean
  /** Every stop, opened or sealed, from the first day; none before it */
  stops: SurpriseStop[]
}

/**
 * What the guest of honour's link shows at `now`. Before the first day: the
 * teaser only, no stops (not even how many). From the first day: every stop,
 * each either opened (what, when, where) or sealed (when it opens and the
 * organisers' clue). A stop opens `openBefore` minutes before it starts (`each`,
 * the surprise's own, 30 by default, #662), at
 * the reveal time (`all`), when an organiser opens it early, or once the trip
 * is over. Never prices, partners' answers or the group's names.
 */
export function surpriseView(s: GroupSurprise, trip: { date: string, stops: SurpriseStopIn[], pickup: string | null }, now: Date = new Date(), openBefore?: number): SurpriseView {
  const today = now.toISOString().slice(0, 10)
  const onTheDay = today >= trip.date
  const lastDate = trip.stops.reduce((d, x) => x.date > d ? x.date : d, trip.date)
  const over = now.getTime() >= Date.parse(`${nextDay(lastDate)}T00:00:00Z`)
  const all = s.opened.includes('all')
  const stops: SurpriseStop[] = onTheDay
    ? trip.stops.map((x) => {
        const at = surpriseOpensAt(s, x.date, x.time, trip.date, openBefore)
        const open = over || all || s.opened.includes(x.product) || (at != null && now.getTime() >= Date.parse(at))
        return open
          ? { open: true as const, time: x.time, date: x.date, label: x.label, place: x.place }
          : { open: false as const, opensAt: at, clue: s.clues[x.product] ?? null }
      })
    : []
  const pickup = s.showPickup ? trip.pickup : null
  return {
    forName: s.forName,
    tease: s.tease,
    wear: s.wear ?? null,
    date: s.showDate ? trip.date : null,
    pickup,
    startsAt: s.showDate ? `${trip.date}T${pickup ?? '00:00'}:00.000Z` : null,
    onTheDay,
    stops
  }
}

/** Days, hours and minutes to `startsAt`; all zero once it has passed */
export function surpriseCountdown(startsAt: string, now: number): { days: number, hours: number, minutes: number } {
  const left = Math.max(0, Date.parse(startsAt) - now)
  const minutes = Math.floor(left / 60_000)
  return { days: Math.floor(minutes / 1440), hours: Math.floor((minutes % 1440) / 60), minutes: minutes % 60 }
}
