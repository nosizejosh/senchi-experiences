/**
 * Who is coming on a shared trip plan (#100, D176): pure rules, so the
 * server and the page agree and the sums are unit-tested in one place
 * (tests/unit/groups/group-roster.test.ts).
 *
 * - The list names people; the plan's group size is never smaller than it.
 *   Putting someone on fills a place nobody has named yet, or adds one;
 *   taking someone off makes the group one smaller (`sizeAfter()`).
 * - Everyone joins every stop unless they skip it. Stays are shared by the
 *   whole group, so they can't be skipped; a stay split over rooms keeps
 *   adding up to the group (`applyRoster()`).
 * - Each person's part of the price is what their stops cost them: each
 *   priced stop shared equally by the places on it, to the pesewa, the
 *   remainders going one pesewa at a time to the first on the list
 *   (`partsByChoices()`). The parts and the unnamed places add up to the
 *   total exactly.
 */
import type { GroupPlanShape } from './groupPlan'

/** The most guests the quote engine prices a day for (`planRequest`): a group never grows past it. System's list limit (#662) only stops adding */
export const GUESTS_MAX = 200

/** A person's note: what the organisers should know, short */
export const ROSTER_NOTE_MAX = 200

export interface RosterPerson { id: string, skips: string[] }

/** A note as kept: trimmed, single spaces, up to 200 characters, no links, markup or phone numbers; null when empty */
export function cleanNote(raw: unknown): string | null | false {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (!s) return null
  // No links or markup, and no phone numbers (7 digits or more, spaces and dashes allowed): numbers are never shown to the group (D160)
  if (s.length > ROSTER_NOTE_MAX || /[<>]|https?:|www\./i.test(s) || /(?:\d[\s\-.()]*){7}/.test(s)) return false
  return s
}

/**
 * The group size after the list changes from `before` to `after` names:
 * joining fills an unnamed place first, otherwise adds one; dropping out
 * takes the place away, never below the names left or 1.
 */
export function sizeAfter(guests: number, before: number, after: number): number {
  if (after >= before) return Math.min(GUESTS_MAX, Math.max(guests, after))
  return Math.max(1, after, guests - (before - after))
}

/**
 * The planner's own count for a stop: what the organiser set in the planner
 * ("for part of the group"), or null for the whole group. Kept as `planned`
 * once the list sets the stop's count; before that, the stop's count is the
 * planner's.
 */
export const plannedOf = (s: { guests?: number, planned?: number | null }): number | null =>
  s.planned !== undefined ? s.planned : (s.guests ?? null)

/**
 * How many of the places nobody has named go on a stop. Stays: all of them.
 * A stop the planner set for part of the group fills up to that count with
 * the named people on it first, so putting a name on the list never adds
 * someone to a stop the planner kept small. Otherwise: all of them.
 */
export function unnamedOn(s: { product: string, guests?: number, planned?: number | null }, guests: number, people: RosterPerson[], stays: Set<string>): number {
  const unnamed = Math.max(0, guests - people.length)
  const planned = stays.has(s.product) ? null : plannedOf(s)
  if (planned == null || planned >= guests) return unnamed
  const named = people.filter(p => !p.skips.includes(s.product)).length
  return Math.min(unnamed, Math.max(0, planned - named))
}

/**
 * The plan with its headcounts from the list: each stop that isn't a stay is
 * for the named people on it plus the unnamed places on it (`unnamedOn()`);
 * no count when that's the whole group, and the planner's own count is kept
 * as `planned`. Stays split over rooms still add up to the group, also when
 * nobody is named. An error when a stop would be left with nobody, or the
 * rooms outnumber the people.
 */
export function applyRoster(plan: GroupPlanShape, people: RosterPerson[], stays: Set<string>): { plan: GroupPlanShape } | { error: string } {
  const guests = plan.guests
  const stops = plan.stops.map(s => ({ ...s }))
  for (const s of stops) {
    if (stays.has(s.product)) continue
    const planned = plannedOf(s)
    const n = people.filter(p => !p.skips.includes(s.product)).length + unnamedOn(s, guests, people, stays)
    if (n < 1) return { error: `Someone has to go to ${s.label}, or ask the group whether to skip it.` }
    s.planned = planned
    if (n < guests) s.guests = n
    else delete s.guests
  }
  const split = stops.filter(s => stays.has(s.product) && s.guests)
  if (split.length) {
    if (split.length > guests) return { error: 'The plan has more rooms than people. Take a room off in the planner first.' }
    let diff = guests - split.reduce((n, s) => n + s.guests!, 0)
    if (diff > 0) split.at(-1)!.guests! += diff
    while (diff < 0) {
      const most = split.reduce((a, b) => (b.guests! > a.guests! ? b : a))
      most.guests!--
      diff++
    }
  }
  return { plan: { ...plan, stops } }
}

/** The plan as the planner shows it: each stop with the planner's own count, not the list's (D176) */
export const plannerView = (plan: GroupPlanShape): GroupPlanShape => ({
  ...plan,
  stops: plan.stops.map(({ planned, ...s }) => {
    const own = planned !== undefined ? planned : (s.guests ?? null)
    const { guests: _g, ...rest } = s
    return own == null ? rest : { ...rest, guests: own }
  })
})

/** Shares `amount` over `n` places to the pesewa: the first `amount % n` get one more */
export function shareOut(amount: number, n: number): number[] {
  if (n <= 0) return []
  const base = Math.floor(amount / n)
  const extra = amount - base * n
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0))
}

/**
 * Each named person's part of the priced stops, and what the places nobody
 * has named yet come to. A stop is shared by the people on it (stays by
 * everyone) and the unnamed places on it (`unnamedOn()`, from `stops`, the
 * plan's stops; without them every unnamed place is on every stop). Stops
 * with no price yet are left out and counted in `unpriced`.
 */
export function partsByChoices(
  lines: Array<{ product: string, amountPesewas: number | null }>,
  people: RosterPerson[],
  guests: number,
  stays: Set<string>,
  stops: Array<{ product: string, guests?: number, planned?: number | null }> = []
): { parts: Record<string, number>, unnamedPesewas: number, unnamed: number, unpriced: number } {
  const unnamed = Math.max(0, guests - people.length)
  const parts: Record<string, number> = Object.fromEntries(people.map(p => [p.id, 0]))
  let unnamedPesewas = 0
  let unpriced = 0
  for (const l of lines) {
    if (l.amountPesewas == null) {
      unpriced++
      continue
    }
    const stop = stops.find(s => s.product === l.product) ?? { product: l.product }
    const others = unnamedOn(stop, guests, people, stays)
    const joining = people.filter(p => !p.skips.includes(l.product))
    // Nobody left on a stop can't be priced as such (applyRoster refuses it); shared by all, so no pesewa is lost
    const empty = joining.length + others === 0
    const on = stays.has(l.product) || empty ? people : joining
    const places = stays.has(l.product) || empty ? unnamed : others
    const shares = shareOut(l.amountPesewas, on.length + places)
    on.forEach((p, i) => { parts[p.id]! += shares[i]! })
    unnamedPesewas += shares.slice(on.length).reduce((n, x) => n + x, 0)
  }
  return { parts, unnamedPesewas, unnamed, unpriced }
}
