/**
 * The two ends of the road past a gate (#1307, D484), from our own list of
 * towns; whoever pins it can change them. Kept apart from gate.ts: the list
 * is long, and no guest's page needs it.
 */
import { straightKm } from '../../../catalogue/shared/utils/nearYou'
import { TOWNS, type Town } from '../../../catalogue/app/lib/ghanaTowns'
import type { GateEnd, GatePoint } from './gate'

/** An end is at least this far off, and a big town this near is said before a smaller one that is nearer */
const END_KM = 3, BIG_KM = 40
/** Is `t` the other way from `from`, seen from the gate */
const opposite = (gate: GatePoint, from: GatePoint, t: GatePoint) => (from.lat - gate.lat) * (t.lat - gate.lat) + (from.lng - gate.lng) * (t.lng - gate.lng) < 0
const nearest = (gate: GatePoint, of: Town[]) => of.map(t => ({ t, km: straightKm(gate, t) })).filter(x => x.km >= END_KM).sort((a, b) => a.km - b.km)[0]?.t ?? null

/** Accra, where most guests set out from, and a town the other way: a big one within 40 km (Akosombo, for a gate at Senchi), else the nearest of any size. For a gate in Accra itself, the two nearest such towns */
export function roadEnds(gate: GatePoint): { from: string | null, to: string | null } {
  const known = TOWNS.filter(t => t.rank <= 2)
  const accra = known.find(t => t.name === 'Accra')!
  const from = straightKm(gate, accra) >= 15 ? accra : nearest(gate, known.filter(t => t !== accra))
  const past = from ? known.filter(t => t.name !== from.name && opposite(gate, from, t)) : []
  const to = nearest(gate, past.filter(t => t.rank === 1 && straightKm(gate, t) <= BIG_KM)) ?? nearest(gate, past)
  return { from: from?.name ?? null, to: to?.name ?? null }
}

export const isRoadEnd = (name: string | null) => name === null || TOWNS.some(t => t.name === name)
/** The ends as points, for opening the page the right way round */
export const endPoints = (names: Array<string | null>): GateEnd[] => names.flatMap((n) => {
  const t = TOWNS.find(x => x.name === n)
  return t ? [{ name: t.name, lat: t.lat, lng: t.lng }] : []
})
/** The towns to choose an end from: the nearest first, then by name */
export function endChoices(gate: GatePoint | null): string[] {
  const names = [...new Set(TOWNS.map(t => t.name))].sort((a, b) => a.localeCompare(b))
  if (!gate) return names
  const near = [...TOWNS].sort((a, b) => straightKm(gate, a) - straightKm(gate, b)).slice(0, 12).map(t => t.name)
  return [...new Set([...near, 'Accra', ...names])]
}
/** A pin that is only a town's own point on our list: it says which town, not where to stand, so Directions uses the words (D484) */
export const isTownPoint = (p: GatePoint) => TOWNS.some(t => straightKm(p, t) < 0.12)
