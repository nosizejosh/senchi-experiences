import type { PlaceKind } from '../../shared/utils/places'
import { askCompany, kmOf, minutesOf, regionWords, SUGGESTIONS_MOST } from './ask'
import { PlaceProblem, type PlaceAdapter, type PlaceFetch } from './types'

/**
 * Google: Places Autocomplete (New) with a session token, Place Details for
 * the place chosen, and the Routes API's matrix.
 * https://developers.google.com/maps/documentation/places/web-service/place-autocomplete
 * https://developers.google.com/maps/documentation/places/web-service/place-details
 * https://developers.google.com/maps/documentation/routes/compute_route_matrix
 *
 * - **The matrix, not Compute Routes:** the same Essentials price for each
 *   road, and one question for them all. TRAFFIC_UNAWARE keeps it Essentials.
 * - **Details asks for no name:** `displayName` alone would make it the Pro
 *   price. The guest's page has the name from the suggestion.
 */
interface Prediction { placePrediction?: { placeId?: string, structuredFormat?: { mainText?: { text?: string }, secondaryText?: { text?: string } }, text?: { text?: string }, types?: string[] } }
interface Component { longText?: string, shortText?: string, types?: string[] }
interface Element { destinationIndex?: number, condition?: string, status?: { code?: number }, distanceMeters?: number, duration?: string }

const HOTEL = new Set(['lodging', 'hotel', 'motel', 'guest_house', 'resort_hotel', 'hostel', 'bed_and_breakfast', 'extended_stay_hotel'])
const TOWN = new Set(['locality', 'sublocality', 'sublocality_level_1', 'neighborhood', 'administrative_area_level_1', 'administrative_area_level_2', 'administrative_area_level_3', 'political'])
const ADDRESS = new Set(['street_address', 'route', 'premise', 'subpremise', 'plus_code', 'postal_code', 'intersection'])
const kindOf = (types: string[] = []): PlaceKind =>
  types.includes('airport') ? 'airport' : types.some(t => HOTEL.has(t)) ? 'hotel' : types.some(t => ADDRESS.has(t)) ? 'address' : types.some(t => TOWN.has(t)) ? 'town' : 'landmark'

const PLACE_ID = /^[\w-]{10,300}$/

export function googlePlaces({ key, fetcher = fetch as PlaceFetch, places = 'https://places.googleapis.com', routes = 'https://routes.googleapis.com' }: { key: string, fetcher?: PlaceFetch, places?: string, routes?: string }): PlaceAdapter {
  const point = (p: { lat: number, lng: number }) => ({ latitude: p.lat, longitude: p.lng })
  const headers = (fields: string) => ({ 'x-goog-api-key': key, 'x-goog-fieldmask': fields })
  const named = (all: Component[] | undefined, type: string) => all?.find(c => c.types?.includes(type))
  const parts = (all: Component[] | undefined) => ({
    town: named(all, 'locality')?.longText ?? named(all, 'administrative_area_level_2')?.longText ?? null,
    region: regionWords(named(all, 'administrative_area_level_1')?.longText), country: named(all, 'country')?.shortText ?? null
  })
  return {
    id: 'google', locateAsks: true, isId: id => PLACE_ID.test(id), roadsMost: 625,
    async suggest(typed, { near, session } = {}) {
      const r = await askCompany<{ suggestions?: Prediction[] }>(fetcher, `${places}/v1/places:autocomplete`, {
        method: 'POST',
        headers: headers('suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.types'),
        body: { input: typed, includedRegionCodes: ['gh'], languageCode: 'en', ...(session ? { sessionToken: session } : {}), ...(near ? { locationBias: { circle: { center: point(near), radius: 50_000 } } } : {}) }
      })
      return (r.suggestions ?? []).flatMap((s) => {
        const p = s.placePrediction
        const name = p?.structuredFormat?.mainText?.text ?? p?.text?.text
        return p?.placeId && name ? [{ id: p.placeId, name, area: p.structuredFormat?.secondaryText?.text?.replace(/,? ?Ghana$/, '') || null, kind: kindOf(p.types) }] : []
      }).slice(0, SUGGESTIONS_MOST)
    },
    async locate(id, { session } = {}) {
      if (!PLACE_ID.test(id)) return null
      const r = await askCompany<{ location?: { latitude: number, longitude: number }, addressComponents?: Component[] }>(fetcher, `${places}/v1/places/${id}${session ? `?${new URLSearchParams({ sessionToken: session })}` : ''}`, { headers: headers('location,addressComponents') })
      return r.location ? { id, name: null, lat: r.location.latitude, lng: r.location.longitude, ...parts(r.addressComponents) } : null
    },
    async reverse(lat, lng) {
      // The Geocoding API (v3): the only one of the three that takes its key in the address, which askCompany() never lets out
      const r = await askCompany<{ status?: string, results?: Array<{ place_id?: string, address_components?: Array<{ long_name?: string, short_name?: string, types?: string[] }> }> }>(fetcher, `https://maps.googleapis.com/maps/api/geocode/json?${new URLSearchParams({ latlng: `${lat},${lng}`, language: 'en', key })}`)
      // This one says no with a 200
      if (r.status && r.status !== 'OK' && r.status !== 'ZERO_RESULTS') throw new PlaceProblem('failed', r.status === 'INVALID_REQUEST' ? 400 : 403)
      const best = r.results?.[0]
      if (!best?.place_id) return null
      const p = parts(best.address_components?.map(c => ({ longText: c.long_name, shortText: c.short_name, types: c.types })))
      return { id: best.place_id, name: p.town, lat, lng, ...p }
    },
    async roads(from, to) {
      const waypoint = (p: { lat: number, lng: number }) => ({ waypoint: { location: { latLng: point(p) } } })
      const r = await askCompany<Element[]>(fetcher, `${routes}/distanceMatrix/v2:computeRouteMatrix`, {
        method: 'POST', headers: headers('originIndex,destinationIndex,duration,distanceMeters,status,condition'),
        body: { origins: [waypoint(from)], destinations: to.map(waypoint), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE' }
      })
      // It answers in any order, and leaves an index of 0 out
      const by = new Map((Array.isArray(r) ? r : []).map(e => [e.destinationIndex ?? 0, e]))
      return to.map((_, i) => {
        const e = by.get(i)
        const s = Number.parseFloat(e?.duration ?? '')
        return e?.condition === 'ROUTE_EXISTS' && !e.status?.code && Number.isFinite(s) ? { minutes: minutesOf(s), km: kmOf(e.distanceMeters ?? 0) } : null
      })
    }
  }
}
