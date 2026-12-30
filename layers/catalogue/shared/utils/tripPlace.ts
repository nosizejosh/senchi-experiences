/**
 * A trip has a To and a From (#1270, D470). To leads in both doors and starts
 * as `DEFAULT_TO`; From is asked only in Near you, and adds the journey. Both
 * are kept on the phone alone and never sent: town names come with each thing
 * on sale (`town`), so the pages can say "in Akosombo" without the list of
 * towns. Pure; tests/unit/catalogue/trip-place.test.ts.
 */
import { shownMinutes, travelMinutes, travelWords, type NearFrom } from './nearYou'
import type { RoadRules } from './plannerDefaults'

/** Where the guest's destination is kept on the phone, beside `NEAR_FROM_KEY` and the same way */
export const NEAR_TO_KEY = 'senchi:near-to'
/** Where a trip goes until the guest says. The one place these words are written */
export const DEFAULT_TO = { name: 'Senchi and the Volta', anywhere: 'Anywhere on the Volta', country: 'Ghana' } as const
export const toName = (to: NearFrom | null): string => to?.name ?? DEFAULT_TO.name

export interface Placed { slug?: string, town?: string | null, place?: { lat: number, lng: number } | null }
/** Minutes by the real road, by slug, where a map company gave them (D467); our own estimate otherwise */
export type KnownRoads = Record<string, number>
export const roadTo = (x: Placed, from: { lat: number, lng: number }, road: RoadRules, known: KnownRoads = {}): number | null =>
  x.place ? known[x.slug ?? ''] ?? travelMinutes(from, x.place, road) : null

/** "in Akosombo", "about 20 min from Akosombo"; a hotel or a landmark has no inside: "right by Volta Hotel" */
export function toWords(x: Placed, to: NearFrom, minutes: number | null): string | null {
  if (x.town && x.town === to.name) return `in ${to.name}`
  if (minutes == null) return null
  return shownMinutes(minutes) === 0 ? `right by ${to.name}` : `${travelWords(minutes)} from ${to.name}`
}
/** "from Accra"; a guest found by their phone or a pin is just "you" */
export const fromWords = (from: NearFrom): string => `from ${from.found ? 'you' : from.name}`
/** A card's one line of travel: near what they chose, or else the town and how far that is for them */
export function travelLine(x: Placed, to: NearFrom | null, from: NearFrom | null, road: RoadRules, known: { to?: KnownRoads, from?: KnownRoads } = {}): string | null {
  if (to) return toWords(x, to, roadTo(x, to, road, known.to))
  const minutes = from && roadTo(x, from, road, known.from)
  const far = from && minutes != null ? shownMinutes(minutes) === 0 ? 'right by you' : `${travelWords(minutes)} ${fromWords(from)}` : null
  return [x.town, far].filter(Boolean).join(', ') || null
}

export interface TownStays<T> { town: string | null, /** The town they chose, not one down the road */ own: boolean, /** From the place they chose, for the nearest of them */ minutes: number, stays: T[] }
/**
 * Stays gathered by town around a place, nearest first (S3): the town itself,
 * then the next along the road. A stay with no place can't be near anything,
 * so it is left out and counted; `within` is held against the shown minutes.
 */
export function staysByTown<T extends Placed>(stays: T[], to: NearFrom, road: RoadRules, within: number, known: KnownRoads = {}): { towns: TownStays<T>[], unplaced: number } {
  const towns = new Map<string, TownStays<T>>()
  const near = stays.flatMap((s) => { const m = roadTo(s, to, road, known); return m == null ? [] : [{ s, m: s.town === to.name ? 0 : m }] })
    .sort((a, b) => shownMinutes(a.m) - shownMinutes(b.m) || a.m - b.m)
  for (const { s, m } of near) {
    if (shownMinutes(m) > within) continue
    const key = s.town ?? `alone:${s.slug}`
    const t = towns.get(key)
    if (t) t.stays.push(s)
    else towns.set(key, { town: s.town ?? null, own: s.town === to.name, minutes: m, stays: [s] })
  }
  return { towns: [...towns.values()].sort((a, b) => Number(b.own) - Number(a.own)), unplaced: stays.length - near.length }
}
/** The town with stays nearest a place, for when none is within reach (S4) */
export function nearestStays<T extends Placed>(stays: T[], to: NearFrom, road: RoadRules, known: KnownRoads = {}): TownStays<T> | null {
  return staysByTown(stays, to, road, Infinity, known).towns.sort((a, b) => a.minutes - b.minutes)[0] ?? null
}
/** How far to look, in minutes: half an hour, an hour, and System → Planner's reach */
export const reachSteps = (reach: number): number[] => [...new Set([30, 60, reach])].filter(m => m <= reach).sort((a, b) => a - b)
/** The closest look that shows something; the whole reach when nothing is that near */
export function reachFor<T extends Placed>(stays: T[], to: NearFrom, road: RoadRules, known: KnownRoads = {}): number {
  const steps = reachSteps(road.reachMinutes)
  return steps.find(m => staysByTown(stays, to, road, m, known).towns.length) ?? steps.at(-1)!
}
/** "30 min", "1 h", "2 h", "1 h 30" */
export const reachWords = (minutes: number): string => travelWords(minutes).replace('about ', '')
/** A place being typed at the end of what a guest is telling me: after "near", "in", "to" or "from", three letters or more. Here, not with the towns, so the page only loads those once it matches */
export const PLACE_BEING_TYPED = /(?:^|[\s,])(?:near|in|at|around|by|to|from)\s+(\p{L}[\p{L}'-]{2,}(?:\s\p{L}*)?)$/iu
