/**
 * Towns the phone can name a spot by, and a guest can type (#889, D382). Only
 * names and points: a town here has no /near page (those are START_PLACES in
 * nearYou.ts, added when a host or partner joins). Loaded with the Near you
 * sheet, never with a page, so the list can grow.
 *
 * Points are to about a kilometre, from GeoNames (geonames.org, CC BY 4.0) and
 * Wikipedia, compared town by town: both have towns on the wrong side of the
 * meridian or 100 km out (docs/code/47-near-you.md). Akosombo and Senchi are
 * where our own catalogue puts them. The airport is left out on purpose: it is
 * a place to land, and starting there puts an airport pick-up on the plan.
 */
import { START_PLACES, straightKm, type NearFrom } from '../../shared/utils/nearYou'

export interface Town { name: string, region: string, lat: number, lng: number, /** 1 shows on the map first, 3 only close up */ rank: 1 | 2 | 3 }

const BY_REGION: Record<string, Array<[string, number, number, (1 | 2 | 3)?]>> = {
  'Greater Accra': [['Accra', 5.604, -0.187, 1], ['Tema', 5.67, -0.017, 1], ['Ada Foah', 5.783, 0.633, 2], ['Dodowa', 5.883, -0.098, 2], ['Prampram', 5.717, 0.1, 2], ['Ashaiman', 5.7, -0.035, 2], ['Madina', 5.67, -0.165, 2], ['Teshie', 5.584, -0.105, 2], ['Afienya', 5.8, 0.004], ['Adenta', 5.714, -0.154], ['East Legon', 5.636, -0.159], ['Legon', 5.65, -0.183], ['Osu', 5.557, -0.186], ['Spintex', 5.633, -0.1], ['Nungua', 5.601, -0.077], ['Lashibi', 5.685, -0.04], ['Sakumono', 5.621, -0.052], ['Tema New Town', 5.654, 0.026], ['Dome', 5.65, -0.236], ['Taifa', 5.66, -0.252], ['Kwabenya', 5.697, -0.251], ['Pokuase', 5.7, -0.302], ['Abokobi', 5.733, -0.2], ['Awoshie', 5.584, -0.278], ['Gbawe', 5.577, -0.31], ['Weija', 5.567, -0.333]],
  'Eastern': [['Koforidua', 6.094, -0.259, 1], ['Akosombo', 6.296, 0.051, 1], ['Senchi', 6.221, 0.087, 2], ['Atimpoku', 6.231, 0.091], ['Kpong', 6.16, 0.063, 2], ['Somanya', 6.104, -0.015, 2], ['Larteh', 5.936, -0.071], ['Akropong', 5.975, -0.085], ['Aburi', 5.848, -0.174, 2], ['Nsawam', 5.809, -0.35, 2], ['Suhum', 6.041, -0.45, 2], ['Asamankese', 5.86, -0.664], ['Akwatia', 6.04, -0.809], ['Kade', 6.094, -0.836], ['Akim Oda', 5.927, -0.986, 2], ['Akim Swedru', 5.894, -1.016], ['Kibi', 6.165, -0.554], ['Begoro', 6.387, -0.377], ['Anyinam', 6.382, -0.549], ['Nkawkaw', 6.546, -0.763, 2], ['Mpraeso', 6.593, -0.735]],
  'Volta': [['Ho', 6.601, 0.471, 1], ['Hohoe', 7.152, 0.474, 2], ['Kpandu', 6.995, 0.293, 2], ['Sogakope', 5.998, 0.588, 2], ['Akatsi', 6.132, 0.799], ['Keta', 5.918, 0.988, 2], ['Anloga', 5.795, 0.897], ['Aflao', 6.12, 1.19, 2], ['Dzodze', 6.237, 0.996]],
  'Oti': [['Dambai', 8.066, 0.179, 2], ['Kete Krachi', 7.794, -0.05, 2]],
  'Central': [['Cape Coast', 5.105, -1.247, 1], ['Elmina', 5.085, -1.351, 2], ['Kasoa', 5.534, -0.417, 2], ['Winneba', 5.351, -0.623, 2], ['Agona Swedru', 5.537, -0.7], ['Apam', 5.285, -0.746], ['Mumford', 5.262, -0.759], ['Mankessim', 5.272, -1.015], ['Saltpond', 5.209, -1.061], ['Anomabu', 5.167, -1.117], ['Assin Fosu', 5.701, -1.287, 2], ['Twifo Praso', 5.614, -1.55], ['Dunkwa', 5.96, -1.778, 2], ['Buduburam', 5.523, -0.477]],
  'Western': [['Takoradi', 4.898, -1.76, 1], ['Sekondi', 4.934, -1.715], ['Shama', 5.018, -1.65], ['Tarkwa', 5.304, -1.99, 2], ['Prestea', 5.434, -2.143], ['Aboso', 5.361, -1.949], ['Dixcove', 4.795, -1.947], ['Axim', 4.866, -2.24, 2], ['Elubo', 5.285, -2.767, 2]],
  'Western North': [['Bibiani', 6.452, -2.316], ['Sefwi Wiawso', 6.206, -2.489, 2]],
  'Ashanti': [['Kumasi', 6.689, -1.624, 1], ['Obuasi', 6.202, -1.668, 2], ['Bekwai', 6.452, -1.579], ['Konongo', 6.617, -1.217, 2], ['Agogo', 6.8, -1.082], ['Effiduase', 6.847, -1.396], ['Mamponteng', 6.733, -1.55], ['Mampong', 7.063, -1.4, 2], ['Ejura', 7.386, -1.356, 2], ['Tepa', 7.006, -2.166]],
  'Ahafo': [['Goaso', 6.804, -2.517, 2], ['Mim', 6.904, -2.561], ['Bechem', 7.09, -2.025], ['Duayaw Nkwanta', 7.175, -2.1]],
  'Bono': [['Sunyani', 7.34, -2.327, 1], ['Berekum', 7.453, -2.584, 2], ['Dormaa Ahenkro', 7.274, -2.873, 2], ['Wenchi', 7.739, -2.104, 2]],
  'Bono East': [['Techiman', 7.591, -1.939, 1], ['Nkoranza', 7.571, -1.709], ['Kintampo', 8.056, -1.731, 2], ['Atebubu', 7.755, -0.981, 2], ['Yeji', 8.225, -0.649, 2]],
  'Northern': [['Tamale', 9.401, -0.839, 1], ['Savelugu', 9.624, -0.827], ['Yendi', 9.443, -0.01, 2], ['Bimbilla', 8.855, 0.059, 2], ['Kpandae', 8.469, -0.011]],
  'Savannah': [['Damongo', 9.083, -1.819, 2], ['Larabanga', 9.219, -1.86], ['Salaga', 8.551, -0.519, 2], ['Sawla', 9.273, -2.414, 2]],
  'North East': [['Nalerigu', 10.527, -0.37, 2]],
  'Upper East': [['Bolgatanga', 10.786, -0.851, 1], ['Navrongo', 10.895, -1.091, 2], ['Bawku', 11.059, -0.242, 2]],
  'Upper West': [['Wa', 10.061, -2.502, 1], ['Jirapa', 10.537, -2.702, 2]]
}

export const TOWNS: Town[] = Object.entries(BY_REGION).flatMap(([region, list]) => list.map(([name, lat, lng, rank = 3]) => ({ name, region, lat, lng, rank })))

/** The nearest named town and how far, in kilometres; null when none is within `within` */
export function nearestTown(spot: { lat: number, lng: number }, within: number): { town: Town, km: number } | null {
  let best: { town: Town, km: number } | null = null
  for (const town of TOWNS) {
    const km = straightKm(spot, town)
    if (!best || km < best.km) best = { town, km }
  }
  return best && best.km <= within ? best : null
}

/** What a spot from the phone or the map is called; `your area` when no town is near enough */
export function nameSpot(spot: { lat: number, lng: number }, within: number): NearFrom {
  const n = nearestTown(spot, within)
  return { slug: null, name: n?.town.name ?? 'your area', lat: spot.lat, lng: spot.lng, found: true, km: n ? Math.round(n.km) : null }
}

/** The towns nearest a spot, closest first, without the one it is already called by: one tap puts a wrong guess right */
export const townsAround = (spot: { lat: number, lng: number, name?: string }, count: number): Town[] =>
  TOWNS.filter(t => t.name !== spot.name).map(t => ({ t, km: straightKm(spot, t) })).sort((a, b) => a.km - b.km).slice(0, count).map(x => x.t)

const ACCRA = TOWNS[0]!
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, '').trim()

/** What a town becomes when it is chosen: a starting place's own page and slug when it has one. A landmark or a hotel is a `spot`, not a town */
export const fromTown = (t: { name: string, lat: number, lng: number, kind?: ProvenPlace['kind'] }): NearFrom => {
  const s = t.kind ? undefined : START_PLACES.find(p => p.name === t.name)
  return s ? { slug: s.slug, name: s.name, lat: s.lat, lng: s.lng } : { slug: null, name: t.name, lat: t.lat, lng: t.lng, ...(t.kind && t.kind !== 'town' ? { spot: true as const } : {}) }
}

/** A place our scouts proved (#1306, D483), as `searchTowns()` takes it beside the towns above */
export type ProvenPlace = Town & { kind: 'town' | 'hotel' | 'landmark' }
/** What GET /api/places/proven gives, without the towns we have already */
export function asProven(list: Array<{ name: string, region: string, lat: number, lng: number, use: string }>): ProvenPlace[] {
  const towns = new Set(TOWNS.map(t => plain(t.name)))
  return list.filter(p => p.use !== 'town' || !towns.has(plain(p.name))).map(({ name, region, lat, lng, use }) => ({ name, region, lat, lng, rank: 3, kind: use === 'town' ? 'town' : use === 'stay' ? 'hotel' : 'landmark' }))
}

/** Places whose name has what was typed: names that start with it first, then the bigger towns, then the closest to `near`; the airport by its name too. `proven`: places our scouts proved, for a field that can start from one */
export function searchTowns(typed: string, count: number, near?: { lat: number, lng: number } | null, proven: ProvenPlace[] = []): Array<{ name: string, region: string, lat: number, lng: number, kind?: ProvenPlace['kind'] }> {
  const q = plain(typed)
  if (!q) return []
  const airport = START_PLACES.filter(p => p.airport).map(p => ({ ...p, rank: 1 as const }))
  return [...TOWNS as Array<Town & Partial<ProvenPlace>>, ...airport, ...proven]
    .map(t => ({ t, at: ` ${plain(t.name)}`.indexOf(` ${q}`) }))
    .filter(x => x.at >= 0)
    .sort((a, b) => Math.sign(a.at) - Math.sign(b.at) || a.t.rank - b.t.rank || straightKm(near ?? ACCRA, a.t) - straightKm(near ?? ACCRA, b.t))
    .slice(0, count)
    .map(x => ({ name: x.t.name, region: x.t.region, lat: x.t.lat, lng: x.t.lng, ...('kind' in x.t && x.t.kind ? { kind: x.t.kind } : {}) }))
}
