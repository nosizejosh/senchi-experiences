import { PLACE_COMPANIES, PLACES_OFF, type PlaceProviderId, type PlacesNow } from '../../shared/utils/places'
import { googlePlaces } from '../places/google'
import { mapboxPlaces } from '../places/mapbox'
import { osmPlaces } from '../places/osm'
import type { PlaceAdapter, PlaceFetch } from '../places/types'

/** The keys, from runtime config (`places`): read when asked, so a Railway variable needs only a restart */
export interface PlaceKeys { mapboxToken?: string, googleKey?: string, osmSearchUrl?: string, osmRoadsUrl?: string, geoapifyKey?: string }
export interface PlaceCompany { adapter: PlaceAdapter, /** Our own server: no company hears what is typed, and it costs nothing a look-up */ ours: boolean, now: PlacesNow }

const text = (v: unknown) => String(v ?? '').trim()
const address = (v: unknown) => /^https?:\/\/[^\s?#]+$/.test(text(v)) ? text(v).replace(/\/+$/, '') : null

/** The company chosen in System → Planner, ready to ask; null for our own list, and for one with no key */
export function placeCompany(provider: PlaceProviderId, keys: PlaceKeys, fetcher?: PlaceFetch): PlaceCompany | null {
  const ready = (adapter: PlaceAdapter, company: keyof typeof PLACE_COMPANIES): PlaceCompany => ({ adapter, ours: PLACE_COMPANIES[company].name === null, now: { on: true, provider, company, ...PLACE_COMPANIES[company] } })
  if (provider === 'mapbox' && text(keys.mapboxToken)) return ready(mapboxPlaces({ token: text(keys.mapboxToken), fetcher }), 'mapbox')
  if (provider === 'google' && text(keys.googleKey)) return ready(googlePlaces({ key: text(keys.googleKey), fetcher }), 'google')
  if (provider === 'osm') {
    const [search, roads] = [address(keys.osmSearchUrl), address(keys.osmRoadsUrl)]
    if (search && roads) return ready(osmPlaces({ search, roads }, fetcher), 'osm')
    if (text(keys.geoapifyKey)) return ready(osmPlaces({ geoapifyKey: text(keys.geoapifyKey) }, fetcher), 'geoapify')
  }
  return null
}

export const placesNowOf = (c: PlaceCompany | null): PlacesNow => c?.now ?? PLACES_OFF
