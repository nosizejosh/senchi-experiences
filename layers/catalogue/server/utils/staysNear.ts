import { START_PLACES, shownMinutes, straightKm, travelMinutes } from '../../shared/utils/nearYou'
import type { RoadRules } from '../../shared/utils/plannerDefaults'
import { TOWNS } from '../../app/lib/ghanaTowns'
import { townOf } from './townOf'

/** What the /stays/near pages, the sitemap and llms.txt need of a record */
export interface StayRecord { slug: string, kind?: string | null, lat?: number | null, lng?: number | null }
export interface NearPage { slug: string, name: string, lat: number, lng: number }

const isStay = (e: StayRecord) => e.kind === 'stay_night'
/** A town's address: "cape-coast" */
const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, '-')

/**
 * The places with a /stays/near page (#1270, D469): each a guest can start
 * from, and each town that has a stay. None while no stay is on the map.
 */
export function stayPlaces(records: StayRecord[], road: RoadRules): NearPage[] {
  const placed = records.filter(e => isStay(e) && e.lat != null && e.lng != null)
  if (!placed.length) return []
  const towns = new Set(placed.map(e => townOf(e, road)))
  return [
    ...TOWNS.filter(t => towns.has(t.name) && !START_PLACES.some(p => p.name === t.name)).map(t => ({ slug: slugOf(t.name), name: t.name, lat: t.lat, lng: t.lng })),
    ...START_PLACES.map(({ slug, name, lat, lng }) => ({ slug, name, lat, lng }))
  ]
}

/** Those with a stay within reach: the pages search engines are told about. The rest answer a guest who comes, and say where the nearest is */
export const listedPlaces = (records: StayRecord[], road: RoadRules): NearPage[] =>
  stayPlaces(records, road).filter(p => (staysFrom(records, p, road)[0]?.minutes ?? Infinity) <= road.reachMinutes)

/** Every placed stay with its shown minutes from a place, nearest first */
export function staysFrom<T extends StayRecord>(records: T[], from: NearPage, road: RoadRules): Array<{ stay: T, town: string | null, minutes: number }> {
  return records.filter(isStay).flatMap((stay) => {
    if (stay.lat == null || stay.lng == null) return []
    const at = { lat: stay.lat, lng: stay.lng }
    const town = townOf(stay, road)
    return [{ stay, town, minutes: town === from.name ? 0 : shownMinutes(travelMinutes(from, at, road)), km: straightKm(from, at) }]
  }).sort((a, b) => a.minutes - b.minutes || a.km - b.km).map(({ km: _km, ...x }) => x)
}
