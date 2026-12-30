import { createError } from 'h3'
import { roadReaches, roundSpot, shownMinutes } from '../../shared/utils/nearYou'
import type { PlaceService, Road, Spot } from '../services/places/types'

/**
 * `near` and `within_minutes` on the public API and the MCP tools (#1270,
 * D469). A town by name, or `lat,lng`, which is rounded to about a kilometre
 * before anything else sees it (D382). What was sent is never put in a
 * refusal's sentence or a log: it can be where somebody lives.
 */
export const WITHIN_MINUTES = { min: 5, max: 720 } as const

export interface NearStart extends Spot { name: string | null, region: string | null }
export interface NearQuery { near?: unknown, within_minutes?: unknown }

const bad = (statusMessage: string) => createError({ statusCode: 400, statusMessage })
const letters = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '')
/** What people call a place we list by another name */
const ALSO: Record<string, string> = { kotoka: 'Kotoka airport', kotokainternationalairport: 'Kotoka airport', accraairport: 'Kotoka airport', sekonditakoradi: 'Takoradi' }

/** A town's name without what often follows it: "Accra, Ghana", "Tamale, Northern Region" */
function townAndRegion(said: string): { town: string, region: string | null } {
  const [town = '', ...rest] = said.replace(/[\s,]+ghana$/i, '').split(',')
  return { town: ALSO[letters(town)] ?? town.trim(), region: rest.length ? letters(rest.join(' ')).replace(/region$/, '') : null }
}

/** Was a place asked for at all? Without one the lists answer from their records alone, with no setting read */
export const asksNear = (q: NearQuery) => q.near !== undefined || q.within_minutes !== undefined

/** Where to count from, and how far; null when `near` wasn't sent */
export async function readNear(q: NearQuery, places: PlaceService): Promise<{ from: NearStart, within: number | null } | null> {
  const within = q.within_minutes === undefined ? null : Number(q.within_minutes)
  if (within !== null && (!/^\d+$/.test(String(q.within_minutes)) || within < WITHIN_MINUTES.min || within > WITHIN_MINUTES.max)) throw bad(`within_minutes is a whole number from ${WITHIN_MINUTES.min} to ${WITHIN_MINUTES.max}.`)
  if (q.near === undefined) {
    if (within !== null) throw bad('within_minutes needs near: a town in Ghana, or lat,lng.')
    return null
  }
  const said = typeof q.near === 'string' ? q.near.trim() : ''
  if (!said || said.length > 80) throw bad('near is a town in Ghana (accra, cape-coast) or lat,lng (5.6,-0.19).')

  const point = /^(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(said)
  if (point) {
    const spot = roundSpot(point[1], point[2])
    if (!spot || !roadReaches(spot)) throw bad('near is outside the area I can work out a road for. Check that it is lat,lng in that order. For someone flying in, use kotoka-airport.')
    const town = await places.reverse(spot.lat, spot.lng)
    return { from: { name: town?.name ?? null, region: town?.region ?? null, ...spot }, within }
  }

  const { town, region } = townAndRegion(said)
  const found = await places.suggest(town.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
  // The whole name or nothing: "nkwanta" is a town of its own that we don't list, not Duayaw Nkwanta
  const at = found.find(p => letters(p.name) === letters(town) && (!region || !p.region || letters(p.region) === region))
  if (!at) {
    const names = found.slice(0, 5).map(p => p.region ? `${p.name} (${p.region})` : p.name)
    throw bad(!names.length ? 'near isn\'t a place we know. Send a town in Ghana (accra, cape-coast) or lat,lng (5.6,-0.19).'
      : names.length === 1 ? `near isn't a place we know by that name. Did you mean ${names[0]}? Send its whole name.`
        : `near could be more than one place${found.length > names.length ? ', for example' : ':'} ${names.join(', ')}. Send the whole name of one.`)
  }
  return { from: { name: at.name, region: at.region, lat: at.lat, lng: at.lng }, within }
}

/**
 * Nearest first by road. Things with no place (or no road) come last with no
 * travel, and are left out when there is a limit: we can't say they are inside
 * it. The limit is held against the minutes shown, so "about 1 h" is within 60.
 */
export async function byRoad<T extends { lat?: number | null, lng?: number | null }>(items: T[], from: Spot, within: number | null, places: PlaceService): Promise<Array<{ item: T, travel: Road | null }>> {
  const placed = items.filter((x): x is T & Spot => x.lat != null && x.lng != null)
  const roads = await places.roads(from, placed.map(p => ({ lat: p.lat, lng: p.lng })))
  const of = new Map<T, Road | null>(placed.map((p, i) => [p, roads[i] ? { ...roads[i], minutes: shownMinutes(roads[i].minutes) } : null]))
  return items
    .map(item => ({ item, travel: of.get(item) ?? null }))
    .filter(x => within === null || (x.travel !== null && x.travel.minutes <= within))
    // The shown minutes first, then the kilometres, so two that read the same still come nearest first
    .sort((a, b) => (a.travel?.minutes ?? Infinity) - (b.travel?.minutes ?? Infinity) || (a.travel?.km ?? 0) - (b.travel?.km ?? 0))
}
