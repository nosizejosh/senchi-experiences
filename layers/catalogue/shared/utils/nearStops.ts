/**
 * Where to sleep, by the day's stops (#1270, D470, boards P1 and P2): how far
 * a stay is from dinner and the cruise, in the planner's words. Every time is
 * System → Planner's estimate, shown as everywhere else. Pure;
 * tests/unit/catalogue/near-stops.test.ts.
 */
import { shownMinutes, travelMinutes } from './nearYou'
import type { RoadRules } from './plannerDefaults'

type Spot = { lat: number, lng: number }
/** A stop with a place: `noun` is what I call it in a sentence, "dinner", "the cruise" */
export interface StopToDo { product: string, noun: string, place: Spot, town: string | null }

const MEALS = /\b(breakfast|brunch|lunch|dinner|supper)\b/i
const THINGS = /\b(cruise|walk|hike|kayaking|boat ride|boat|tour|safari|pool|picnic|class|show|massage)\b/i
/** "Riverside dinner" is dinner, "Island cruise on the Volta" the cruise; anything else goes by its own name */
export function stopNoun(label: string): string {
  const meal = MEALS.exec(label)?.[1]
  if (meal) return meal.toLowerCase()
  const thing = THINGS.exec(label)?.[1]
  return thing ? `the ${thing.toLowerCase()}` : `the ${label.charAt(0).toLowerCase()}${label.slice(1)}`
}

/** The day's stops to be near, in order: what they do and eat, not cars, cakes or beds; two at one spot are the first of them */
export function stopsToBeNear(stops: Array<{ product: string, label: string, kind: string | null, place?: Spot | null, town?: string | null }>): StopToDo[] {
  const out: StopToDo[] = []
  for (const s of stops) {
    if (!s.place || (s.kind && ['transfer', 'add_on', 'stay_night'].includes(s.kind))) continue
    if (out.some(o => o.place.lat === s.place!.lat && o.place.lng === s.place!.lng)) continue
    out.push({ product: s.product, noun: stopNoun(s.label), place: s.place, town: s.town ?? null })
  }
  return out
}

const minutesTo = (a: Spot, b: Spot, road: RoadRules) => shownMinutes(travelMinutes(a, b, road))
/** Each stop's minutes from a stay, the closest first */
export const fromStops = (place: Spot, stops: StopToDo[], road: RoadRules) =>
  stops.map(s => ({ noun: s.noun, minutes: minutesTo(s.place, place, road) })).sort((a, b) => a.minutes - b.minutes)

const span = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`
/** "10 min from dinner and 20 min from the cruise", "right by dinner"; the two closest, since more is a list */
export function nearWords(place: Spot | null | undefined, stops: StopToDo[], road: RoadRules): string | null {
  if (!place || !stops.length) return null
  return fromStops(place, stops, road).slice(0, 2).map(s => s.minutes === 0 ? `right by ${s.noun}` : `${span(s.minutes)} from ${s.noun}`).join(' and ')
}
/** How near a stay is to all of them, to sort by: the minutes to each, added up */
export const nearScore = (place: Spot | null | undefined, stops: StopToDo[], road: RoadRules): number =>
  place ? fromStops(place, stops, road).reduce((n, s) => n + s.minutes, 0) : Infinity

/** The road between the stops: the minutes from each to the next, and what that means for a bed */
export function stopsApart(stops: StopToDo[], road: RoadRules): { legs: number[], words: string } | null {
  if (stops.length < 2) return null
  const legs = stops.slice(1).map((s, i) => minutesTo(stops[i]!.place, s.place, road))
  const far = Math.max(...stops.flatMap((a, i) => stops.slice(i + 1).map(b => minutesTo(a.place, b.place, road))))
  const both = stops.length === 2 ? 'both' : 'all of them'
  return { legs, words: far === 0 ? 'Your stops are next to each other.' : far <= 30 ? `Your stops are ${span(far)} apart, so a bed near one is close to ${both}.` : `Your stops are up to ${span(far)} apart. The beds nearest ${both} come first.` }
}

/** "About 20 min to Senchi" between two stops in different towns; null when it is no journey */
export function legWords(a: { place?: Spot | null, town?: string | null } | null | undefined, b: { place?: Spot | null, town?: string | null } | null | undefined, road: RoadRules): { words: string, minutes: number } | null {
  if (!a?.place || !b?.place || !b.town || a.town === b.town) return null
  const minutes = minutesTo(a.place, b.place, road)
  return minutes ? { words: `About ${span(minutes)} to ${b.town}`, minutes } : null
}

const NEARER = /\b(?:closer|nearer|nearest|closest|near|close)(?:\s+to)?\s+(?:(?:the|my|our)\s+)?(.+?)[.!?]*$/i
/** Is it the bed they mean? "Somewhere closer to the cruise", "a room near dinner", "closer please"; never "add lunch near the cruise" or "move dinner closer" */
export const asksForBed = (text: string): boolean => !/^\s*(?:please\s+)?(?:move|skip|drop|remove|cancel)\b/i.test(text)
  && (/\b(?:sleep|stay(?:ing)?|bed|room|lodge|flat|chalet|cabin|studio|hotel)\b/i.test(text)
    || (!/^\s*(?:please\s+)?(?:add|include|plus|and)\b/i.test(text) && /\b(?:somewhere|anywhere|place)\b/i.test(text))
    || /^\s*(?:(?:something|a bit|much|even|can (?:we|i) be)\s+)?(?:closer|nearer|closest|nearest)\b/i.test(text))

/** "Somewhere closer to the cruise": which stop, or a town that has a stay; null when it names neither */
export function nearerTo(text: string, stops: StopToDo[], stays: Array<{ place?: Spot | null, town?: string | null }>): { words: string, place: Spot } | null {
  const said = NEARER.exec(text)?.[1]?.toLowerCase()
  if (!said) return null
  const stop = stops.find(s => said.includes(s.noun.replace(/^the /, '')))
  if (stop) return { words: stop.noun, place: stop.place }
  const stay = stays.find(s => s.town && s.place && said.includes(s.town.toLowerCase()))
  return stay ? { words: stay.town!, place: stay.place! } : null
}
