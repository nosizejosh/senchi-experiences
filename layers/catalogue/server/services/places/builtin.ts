import { nearestTown, searchTowns, TOWNS } from '../../../app/lib/ghanaTowns'
import { roadReaches, START_PLACES, straightKm, travelMinutes } from '../../../shared/utils/nearYou'
import type { RoadRules } from '../../../shared/utils/plannerDefaults'
import type { Place, PlaceService } from './types'

const idOf = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, '-')
const asPlace = (t: { name: string, region: string, lat: number, lng: number }): Place => {
  // A starting place keeps the exact point its /near page counts from, so the API and the page say the same time
  const s = START_PLACES.find(p => p.name === t.name)
  return { id: s?.slug ?? idOf(t.name), name: t.name, region: t.region, lat: s?.lat ?? t.lat, lng: s?.lng ?? t.lng }
}

/**
 * Places without a provider (#1270): the towns the Near you sheet knows and
 * the travel estimate of D182 and D275 (the straight line, a road factor and
 * an average speed, System → Planner). No network, no key, no cost.
 */
export const builtinPlaces = (road: RoadRules): PlaceService => ({
  async suggest(typed, near) {
    // A code or a street number is no town: "GA-183-8164" must not find one beginning with "Ga"
    if (/\d/.test(typed)) return []
    return searchTowns(typed.replace(/[-_]+/g, ' '), 8, near).map(asPlace)
  },
  async locate(id) {
    const t = [...START_PLACES, ...TOWNS].find(p => idOf(p.name) === id)
    return t ? asPlace(t) : null
  },
  async reverse(lat, lng) {
    const n = nearestTown({ lat, lng }, road.nameWithinKm)
    return n ? asPlace(n.town) : null
  },
  async roads(from, to) {
    return to.map(p => roadReaches(from) && roadReaches(p)
      ? { minutes: travelMinutes(from, p, road), km: Math.round(straightKm(from, p) * road.roadFactorPercent / 100) }
      : null)
  }
})
