import { nearestTown } from '../../../catalogue/app/lib/ghanaTowns'

/**
 * The town a shared plan is in, for the words under its link (#1198): from
 * its stops' own places on the map, never from the host's name, since the
 * site covers more than Senchi. Used on the server only (`planTown()`): the
 * list of towns never loads with a page.
 */
export interface PlacedStop { kind: string | null, lat: number | null, lng: number | null }

/** The towns of the stops in the order given, each once. A ride is never where a trip is, and a place further than `within` km from any town we know has none */
export function townsOf(stops: PlacedStop[], within: number): string[] {
  return [...new Set(stops.flatMap((s) => {
    if (s.kind === 'transfer' || s.lat == null || s.lng == null) return []
    const n = nearestTown({ lat: s.lat, lng: s.lng }, within)
    return n ? [n.town.name] : []
  }))]
}

/** "Akosombo", "Akosombo and Senchi", "Akosombo, Senchi and more"; null for none */
export const townWords = (towns: string[]): string | null =>
  !towns.length ? null : towns.length > 2 ? `${towns[0]}, ${towns[1]} and more` : towns.join(' and ')
