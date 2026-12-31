import type { RoadRules } from '../../shared/utils/plannerDefaults'
import { nearestTown } from '../../app/lib/ghanaTowns'

/**
 * The town a thing on sale is in (#1270, D470), as the Near you sheet names
 * it: within System → Planner's `outKm`. Sent with every card so a page can say
 * "in Akosombo" without the list of towns, and without telling us which town
 * the guest is looking at.
 */
export const townOf = (p: { lat?: number | null, lng?: number | null }, road: Pick<RoadRules, 'outKm'>): string | null =>
  p.lat == null || p.lng == null ? null : nearestTown({ lat: p.lat, lng: p.lng }, Number(road.outKm))?.town.name ?? null
