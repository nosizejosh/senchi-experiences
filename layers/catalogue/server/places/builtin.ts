import { START_PLACES, straightKm, travelMinutes } from '../../shared/utils/nearYou'
import type { RoadRules } from '../../shared/utils/plannerDefaults'
import type { FoundPlace } from '../../shared/utils/places'
import { nearestTown, searchTowns, TOWNS } from '../../app/lib/ghanaTowns'
import type { PlaceAdapter } from './types'
import { SUGGESTIONS_MOST } from './ask'

/**
 * Our own 133 towns and the straight-line model (D182, D275, D382): asks
 * nobody, costs nothing and never fails, so it is what runs with no key set
 * and whenever a map company has no answer. The words and the minutes are the
 * Near you sheet's own, from the same functions.
 */
export function builtinPlaces(road: RoadRules): PlaceAdapter {
  const slug = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, '-')
  const all = [...TOWNS, ...START_PLACES.filter(p => p.airport)]
  const found = (t: { name: string, region: string, lat: number, lng: number }): FoundPlace => ({ id: slug(t.name), name: t.name, lat: t.lat, lng: t.lng, town: t.name, region: t.region, country: 'GH' })
  return {
    id: 'builtin', locateAsks: false, isId: () => true, roadsMost: Infinity,
    async suggest(typed, { near } = {}) {
      return searchTowns(typed, SUGGESTIONS_MOST, near).map(t => ({ id: slug(t.name), name: t.name, area: t.region, kind: START_PLACES.some(p => p.airport && p.name === t.name) ? 'airport' as const : 'town' as const }))
    },
    async locate(id) {
      const t = all.find(x => slug(x.name) === id)
      return t ? found(t) : null
    },
    async reverse(lat, lng) {
      const n = nearestTown({ lat, lng }, Number(road.nameWithinKm))
      return n ? { ...found(n.town), lat, lng } : null
    },
    async roads(from, to) {
      return to.map(p => ({ minutes: travelMinutes(from, p, road), km: Math.round(straightKm(from, p) * Number(road.roadFactorPercent) / 10) / 10 }))
    }
  }
}
