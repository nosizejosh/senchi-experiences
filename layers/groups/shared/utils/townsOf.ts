import { nearestTown } from '../../../catalogue/app/lib/ghanaTowns'
import { inAccra } from '../../../catalogue/shared/utils/nearYou'

/**
 * The town a shared plan is in, for the words under its link (#1198): from
 * its stops' own places on the map, never from the host's name, since the
 * site covers more than Senchi. Used on the server only (`planTown()`): the
 * list of towns never loads with a page.
 */
export interface PlacedStop { kind: string | null, lat: number | null, lng: number | null }
/** System → Planner's `outKm` (how near a town a place counts as in it) and `accraKm` (Osu, Legon and Madina are all "Accra") */
export interface TownRules { outKm: number, accraKm: number }

/** A ride is never where a trip is */
export const onTheMap = (s: PlacedStop): s is { kind: string | null, lat: number, lng: number } => s.kind !== 'transfer' && s.lat != null && s.lng != null
const townOf = (p: { lat: number, lng: number }, rules: TownRules): string | null =>
  inAccra(p, rules.accraKm) ? 'Accra' : nearestTown(p, rules.outKm)?.town.name ?? null

/** The towns of the stops in the order given, each once; one far from any town we know has none */
export const townsOf = (stops: PlacedStop[], rules: TownRules): string[] =>
  [...new Set(stops.filter(onTheMap).flatMap(s => townOf(s, rules) ?? []))]

/** The one town every listing on the map is in; null when they are in several, or any is far from a town */
export function onlyTown(listings: PlacedStop[], rules: TownRules): string | null {
  const all = new Set(listings.filter(onTheMap).map(s => townOf(s, rules)))
  return all.size === 1 ? [...all][0]! : null
}

/** "Akosombo", "Akosombo and Senchi", "Akosombo, Senchi and more"; null for none */
export const townWords = (towns: string[]): string | null =>
  !towns.length ? null : towns.length > 2 ? `${towns[0]}, ${towns[1]} and more` : towns.join(' and ')
