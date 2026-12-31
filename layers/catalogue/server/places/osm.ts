import type { PlaceKind } from '../../shared/utils/places'
import { areaWords, askCompany, idWithPlace, kmOf, minutesOf, placeInId, regionWords, SUGGESTIONS_MOST } from './ask'
import type { PlaceAdapter, PlaceFetch } from './types'

/**
 * OpenStreetMap, two ways, both ours to keep:
 *
 * - **Hosted by us:** Photon for places (https://github.com/komoot/photon) and
 *   OSRM for roads (https://project-osrm.org/docs/v5.24.0/api/#table-service),
 *   each at its own address. Never the public demo servers, whose rules are
 *   for trying them out.
 * - **Hosted for us:** Geoapify, with its key and no addresses
 *   (https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/ and
 *   https://apidocs.geoapify.com/docs/route-matrix/). It says its answers may
 *   be cached and stored.
 */
export type OsmHost = { search: string, roads: string } | { geoapifyKey: string }

interface Named { name: string, lat: number, lng: number, town: string | null, region: string | null, country: string | null, kind: PlaceKind, area: string | null }

interface PhotonFeature { geometry?: { coordinates?: [number, number] }, properties?: { name?: string, housenumber?: string, street?: string, locality?: string, district?: string, city?: string, state?: string, countrycode?: string, osm_key?: string, osm_value?: string } }
const LODGING = new Set(['hotel', 'guest_house', 'motel', 'hostel', 'chalet', 'apartment', 'resort'])
const photonKind = (key?: string, value?: string): PlaceKind =>
  key === 'aeroway' ? 'airport' : key === 'tourism' && LODGING.has(value ?? '') ? 'hotel' : key === 'place' && value !== 'house' ? 'town' : key === 'highway' || value === 'house' ? 'address' : 'landmark'
function fromPhoton(f: PhotonFeature): Named | null {
  const p = f.properties ?? {}
  const [lng, lat] = f.geometry?.coordinates ?? []
  const name = p.name ?? (p.street ? [p.housenumber, p.street].filter(Boolean).join(' ') : null)
  if (!name || typeof lat !== 'number' || typeof lng !== 'number') return null
  const kind = photonKind(p.osm_key, p.osm_value)
  const region = regionWords(p.state)
  return { name, lat, lng, kind, region, town: p.city ?? (kind === 'town' ? name : null), country: p.countrycode?.toUpperCase() ?? null, area: areaWords(name, p.district ?? p.locality, p.city, region) }
}

interface GeoapifyPlace { name?: string, address_line1?: string, lat?: number, lon?: number, city?: string, suburb?: string, state?: string, country_code?: string, result_type?: string, category?: string }
function fromGeoapify(p: GeoapifyPlace): Named | null {
  const name = p.name ?? p.address_line1
  if (!name || typeof p.lat !== 'number' || typeof p.lon !== 'number') return null
  const kind: PlaceKind = p.category?.startsWith('airport') ? 'airport' : p.category?.startsWith('accommodation') ? 'hotel' : p.result_type === 'amenity' ? 'landmark' : p.result_type === 'street' || p.result_type === 'building' ? 'address' : 'town'
  const region = regionWords(p.state)
  return { name, lat: p.lat, lng: p.lon, kind, region, town: p.city ?? (kind === 'town' ? name : null), country: p.country_code?.toUpperCase() ?? null, area: areaWords(name, p.suburb, p.city, region) }
}

export function osmPlaces(host: OsmHost, fetcher: PlaceFetch = fetch as PlaceFetch): PlaceAdapter {
  const ours = 'search' in host ? host : null
  const geoapify = (path: string, q: Record<string, string> = {}) => `https://api.geoapify.com/v1/${path}?${new URLSearchParams({ ...q, apiKey: 'geoapifyKey' in host ? host.geoapifyKey : '' })}`
  const inGhana = (p: Named | null): p is Named => !!p && (!p.country || p.country === 'GH')

  async function named(typed: string, near?: { lat: number, lng: number } | null): Promise<Named[]> {
    if (!ours) {
      const r = await askCompany<{ results?: GeoapifyPlace[] }>(fetcher, geoapify('geocode/autocomplete', { text: typed, format: 'json', filter: 'countrycode:gh', lang: 'en', limit: String(SUGGESTIONS_MOST), ...(near ? { bias: `proximity:${near.lng},${near.lat}` } : {}) }))
      return (r.results ?? []).map(fromGeoapify).filter(inGhana)
    }
    // Ghana and a little around it, west, south, east, north: Photon has no filter by country
    const r = await askCompany<{ features?: PhotonFeature[] }>(fetcher, `${ours.search}/api?${new URLSearchParams({ q: typed, lang: 'en', limit: String(SUGGESTIONS_MOST * 2), bbox: '-3.3,4.7,1.3,11.2', ...(near ? { lat: String(near.lat), lon: String(near.lng) } : {}) })}`)
    return (r.features ?? []).map(fromPhoton).filter(inGhana)
  }
  const place = ({ kind: _kind, area: _area, ...p }: Named) => p

  return {
    id: 'osm', locateAsks: false, isId: () => true, roadsMost: 100,
    async suggest(typed, { near } = {}) {
      // A road or a town is often several pieces with one name in one place: said once
      const seen = new Set<string>()
      return (await named(typed, near)).filter((p) => {
        const k = `${p.name}|${p.area}`
        return seen.has(k) ? false : !!seen.add(k)
      }).slice(0, SUGGESTIONS_MOST).map(p => ({ id: idWithPlace(place(p)), name: p.name, area: p.area, kind: p.kind }))
    },
    async locate(id) {
      return placeInId(id)
    },
    async reverse(lat, lng) {
      const p = ours
        ? fromPhoton((await askCompany<{ features?: PhotonFeature[] }>(fetcher, `${ours.search}/reverse?${new URLSearchParams({ lat: String(lat), lon: String(lng), lang: 'en' })}`)).features?.[0] ?? {})
        : fromGeoapify((await askCompany<{ results?: GeoapifyPlace[] }>(fetcher, geoapify('geocode/reverse', { lat: String(lat), lon: String(lng), format: 'json', lang: 'en' }))).results?.[0] ?? {})
      return p ? { id: idWithPlace({ ...place(p), lat, lng }), ...place(p), lat, lng } : null
    },
    async roads(from, to) {
      const at = (p: { lat: number, lng: number }) => [p.lng, p.lat] as [number, number]
      const [times, metres] = ours
        ? await askCompany<{ durations?: Array<Array<number | null>>, distances?: Array<Array<number | null>> }>(fetcher, `${ours.roads}/table/v1/driving/${[from, ...to].map(p => at(p).join(',')).join(';')}?sources=0&destinations=${to.map((_, i) => i + 1).join(';')}&annotations=duration,distance`).then(r => [r.durations?.[0], r.distances?.[0]])
        : await askCompany<{ sources_to_targets?: Array<Array<{ time?: number | null, distance?: number | null }>> }>(fetcher, geoapify('routematrix'), { method: 'POST', body: { mode: 'drive', sources: [{ location: at(from) }], targets: to.map(p => ({ location: at(p) })) } }).then(r => [r.sources_to_targets?.[0]?.map(x => x.time ?? null), r.sources_to_targets?.[0]?.map(x => x.distance ?? null)])
      return to.map((_, i) => {
        const [s, m] = [times?.[i], metres?.[i]]
        return typeof s === 'number' && typeof m === 'number' ? { minutes: minutesOf(s), km: kmOf(m) } : null
      })
    }
  }
}
