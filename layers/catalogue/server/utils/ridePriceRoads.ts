import { rulesNow } from '~~/server/utils/ruleSettings'
import { nearestTown, TOWNS } from '../../app/lib/ghanaTowns'
import { START_PLACES } from '../../shared/utils/nearYou'
import { isPoint, PLACE_TERMS, type MapPoint } from '../../shared/utils/places'
import { ROAD_RULES } from '../../shared/utils/plannerRules'
import type { BookedPlace, RidePlace, RideRoads } from '../../shared/utils/ridePrice'
import { builtinPlaces } from '../places/builtin'
import { placeService, type ForGuest } from './placeService'

/**
 * Places and roads for a ride's price (#1121, D531), through the one door for
 * both (D467). A booking keeps the road it was priced by, so the road is asked
 * only of somebody whose answer may be kept: OpenStreetMap once it is chosen in
 * System → Planner, and otherwise our own estimate, whichever other company
 * answers what a guest types.
 */

/** An owner's own places come from our list of towns: no company's answer may be kept on an organisation */
export async function ownTown(id: string): Promise<RidePlace | null> {
  const t = await builtinPlaces(await rulesNow(ROAD_RULES)).locate(id)
  return t ? { id: t.id, name: t.name!, lat: t.lat, lng: t.lng, region: t.region } : null
}
/** Every town an owner can choose, and the airport, by name */
export const ownTowns = async (): Promise<RidePlace[]> => (await Promise.all([...TOWNS, ...START_PLACES.filter(p => p.airport)].map(t => ownTown(t.name.toLowerCase().replace(/[^a-z]+/g, '-'))))).filter((t): t is RidePlace => !!t).sort((a, b) => a.name.localeCompare(b.name, 'en'))
/** The middle of an area a day's hire is priced by, when it is a town we know */
export const areaMiddle = (area: string): MapPoint | null => TOWNS.find(t => t.name.toLowerCase() === area.toLowerCase()) ?? null

/** A place somebody chose, and what of it a booking may keep. Null when it can't be found now */
export async function tripPlace(id: string, guest?: ForGuest): Promise<{ place: MapPoint & { region: string | null, town: string | null }, keep: BookedPlace } | null> {
  const { by, answer: p } = await (await placeService(guest)).locate(id)
  if (!p || !isPoint(p.lat, p.lng)) return null
  const near = nearestTown(p, Number((await rulesNow(ROAD_RULES)).nameWithinKm))?.town ?? null
  const terms = PLACE_TERMS[by]
  // A company whose words we may not keep: the town it is in or near, from our own list
  const mine = terms.suggestions === null
  const [town, region] = mine ? [p.town ?? near?.name ?? null, p.region ?? near?.region ?? null] : [near?.name ?? null, near?.region ?? null]
  const point = terms.points === null ? { lat: p.lat, lng: p.lng } : { lat: null, lng: null }
  return { place: { lat: p.lat, lng: p.lng, region: p.region ?? region, town: p.town ?? town }, keep: { name: (mine ? p.name : null) ?? town ?? 'the place chosen', ...point, region, town } }
}

export interface MeasuredRoads { roads: RideRoads, minutes: RideRoads, by: 'builtin' | 'osm' }
/** From the base to the pick-up, the trip, and from where it ends back to the base: each way is as long as the other */
export async function rideRoads(base: MapPoint, from: MapPoint, to: MapPoint, guest?: ForGuest): Promise<MeasuredRoads> {
  const service = await placeService(guest)
  const ask = service.now.provider === 'osm' ? service.roads : async (a: MapPoint, b: MapPoint[]) => ({ by: 'builtin' as const, answer: (await builtinPlaces(await rulesNow(ROAD_RULES)).roads(a, b)).map(r => r!) })
  const [ends, trip] = await Promise.all([ask(base, [from, to]), ask(from, [to])])
  const [out, home] = [ends.answer[0]!, ends.answer[1]!]
  return {
    roads: { out: out.km, trip: trip.answer[0]!.km, home: home.km },
    minutes: { out: out.minutes, trip: trip.answer[0]!.minutes, home: home.minutes },
    by: ends.by === 'osm' || trip.by === 'osm' ? 'osm' : 'builtin'
  }
}
