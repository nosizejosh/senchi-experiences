import type { PlaceKind } from '../../shared/utils/places'
import { areaWords, askCompany, idWithPlace, kmOf, minutesOf, placeInId, regionWords, SUGGESTIONS_MOST } from './ask'
import type { PlaceAdapter, PlaceFetch } from './types'

/**
 * Mapbox: Geocoding v6 (temporary: nothing kept) and the Matrix API.
 * https://docs.mapbox.com/api/search/geocoding/ and
 * https://docs.mapbox.com/api/navigation/matrix/
 *
 * Geocoding v6 has towns, streets and addresses but **no landmarks or
 * hotels**: Mapbox moved those to its Search Box API (docs/code/79-places.md).
 */
interface Feature { geometry?: { coordinates?: [number, number] }, properties?: { name?: string, feature_type?: string, place_formatted?: string, coordinates?: { longitude: number, latitude: number }, context?: Record<string, { name?: string, country_code?: string } | undefined> } }

const KINDS: Record<string, PlaceKind> = { address: 'address', street: 'address', secondary_address: 'address' }

export function mapboxPlaces({ token, fetcher = fetch as PlaceFetch, base = 'https://api.mapbox.com' }: { token: string, fetcher?: PlaceFetch, base?: string }): PlaceAdapter {
  const placeOf = (f: Feature) => {
    const p = f.properties ?? {}
    const c = p.context ?? {}
    const [lng, lat] = p.coordinates ? [p.coordinates.longitude, p.coordinates.latitude] : f.geometry?.coordinates ?? []
    if (typeof lat !== 'number' || typeof lng !== 'number' || !p.name) return null
    const isTown = p.feature_type === 'place' || p.feature_type === 'locality'
    return {
      name: p.name, lat, lng, kind: KINDS[p.feature_type ?? ''] ?? 'town' as PlaceKind,
      town: isTown ? p.name : c.place?.name ?? c.locality?.name ?? null, region: regionWords(c.region?.name), country: c.country?.country_code?.toUpperCase() ?? null,
      area: areaWords(p.name, c.neighborhood?.name, c.locality?.name, c.place?.name, regionWords(c.region?.name))
    }
  }
  const geocode = (path: string, q: Record<string, string>) => askCompany<{ features?: Feature[] }>(fetcher, `${base}/search/geocode/v6/${path}?${new URLSearchParams({ ...q, access_token: token })}`)
  return {
    id: 'mapbox', locateAsks: false, isId: () => true, roadsMost: 24,
    async suggest(typed, { near } = {}) {
      // A semicolon means a batch to it, and more than 20 words are refused
      const q = typed.replace(/;/g, ' ').split(/\s+/).slice(0, 20).join(' ')
      const r = await geocode('forward', { q, country: 'gh', limit: String(SUGGESTIONS_MOST), autocomplete: 'true', language: 'en', ...(near ? { proximity: `${near.lng},${near.lat}` } : {}) })
      return (r.features ?? []).map(placeOf).filter(p => p !== null).map(({ area, kind, ...p }) => ({ id: idWithPlace(p), name: p.name, area, kind }))
    },
    async locate(id) {
      return placeInId(id)
    },
    async reverse(lat, lng) {
      const p = placeOf((await geocode('reverse', { longitude: String(lng), latitude: String(lat), language: 'en' })).features?.[0] ?? {})
      if (!p) return null
      const { area: _area, kind: _kind, ...place } = { ...p, lat, lng }
      return { id: idWithPlace(place), ...place }
    },
    async roads(from, to) {
      const points = [from, ...to].map(p => `${p.lng},${p.lat}`).join(';')
      const q = new URLSearchParams({ sources: '0', destinations: to.map((_, i) => i + 1).join(';'), annotations: 'duration,distance', access_token: token })
      const r = await askCompany<{ durations?: Array<Array<number | null>>, distances?: Array<Array<number | null>> }>(fetcher, `${base}/directions-matrix/v1/mapbox/driving/${points}?${q}`)
      return to.map((_, i) => {
        const [s, m] = [r.durations?.[0]?.[i], r.distances?.[0]?.[i]]
        return typeof s === 'number' && typeof m === 'number' ? { minutes: minutesOf(s), km: kmOf(m) } : null
      })
    }
  }
}
