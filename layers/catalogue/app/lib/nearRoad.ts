/**
 * The road in the Near you sheet (#889, D382): what's on from where the guest
 * starts, gathered by town and drawn from them at the foot to the furthest at
 * the top. Pure; tests/unit/catalogue/near-map.test.ts.
 */
import type { RoadRules } from '../../shared/utils/plannerDefaults'
import { shownMinutes, travelMinutes } from '../../shared/utils/nearYou'
import { nearestTown } from './ghanaTowns'

export interface RoadStop { name: string, minutes: number, what: string }

/** Up to `most` towns with things on, the nearest ones, listed furthest first. A thing with no town within `road.outKm` goes by its own name */
export function roadStops(items: Array<{ name: string, place?: { lat: number, lng: number } | null, /** As on its card, when the card has a time */ minutes?: number | null }>, from: { lat: number, lng: number }, road: RoadRules, most = 3): RoadStop[] {
  const towns = new Map<string, { minutes: number, names: string[] }>()
  for (const i of items) {
    if (!i.place) continue
    const name = nearestTown(i.place, road.outKm)?.town.name ?? i.name
    const minutes = i.minutes ?? travelMinutes(from, i.place, road)
    const t = towns.get(name)
    if (t) { t.names.push(i.name); t.minutes = Math.min(t.minutes, minutes) }
    else towns.set(name, { minutes, names: [i.name] })
  }
  return [...towns].map(([name, t]) => ({ name, minutes: t.minutes, what: t.names.length > 1 ? `${t.names[0]} and ${t.names.length - 1} more` : t.names[0] === name ? '' : t.names[0]! }))
    .sort((a, b) => shownMinutes(a.minutes) - shownMinutes(b.minutes) || a.minutes - b.minutes)
    .slice(0, most)
    .reverse()
}

/** Where stop `i` of `count` sits across, the guest being the last: each a little further right than the one below, so the road never runs under its words */
export const roadX = (i: number, count: number) => 28 + (count - i) * 28
/** Its line, from the guest at the foot up through each stop */
export function roadPath(count: number): string {
  const y = (i: number) => i * 78 + (i === count ? 15 : 14)
  let d = `M${roadX(count, count)} ${y(count)}`
  for (let i = count - 1; i >= 0; i--) {
    const mid = (y(i) + y(i + 1)) / 2
    d += `C${roadX(i + 1, count)} ${mid} ${roadX(i, count)} ${mid} ${roadX(i, count)} ${y(i)}`
  }
  return d
}
