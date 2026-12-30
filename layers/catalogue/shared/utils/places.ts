/**
 * The place service (#1270, D467): what a place, a suggestion and a road are,
 * whoever answers. The adapters are in layers/catalogue/server/places, the one
 * door in layers/catalogue/server/utils/placeService.ts. Pure and small: the
 * Near you sheet reads it too. docs/code/79-places.md
 */
export interface MapPoint { lat: number, lng: number }

/** Who answers: our own list and straight line, or a map company */
export const PLACE_PROVIDERS = ['builtin', 'osm', 'mapbox', 'google'] as const
export type PlaceProviderId = typeof PLACE_PROVIDERS[number]

export type PlaceKind = 'town' | 'landmark' | 'hotel' | 'address' | 'airport'

/** One line under what was typed. `id` is given back to `locate()`, and only to the one who gave it */
export interface PlaceSuggestion { id: string, name: string, /** What it is in or near: "Volta", "Osu, Accra" */ area: string | null, kind: PlaceKind }
/** A place on the map. `name` is null when the company answers with the point alone: the suggestion had it */
export interface FoundPlace extends MapPoint { id: string, name: string | null, town: string | null, region: string | null, /** Two letters: GH */ country: string | null }
export interface RoadTime { minutes: number, km: number }

/**
 * What a company lets us keep, in days: 0 nothing, null no limit. Read in its
 * terms on 30 December 2026 (docs/code/79-places.md says where). A fixed
 * guarantee, not a setting (D193): a longer time would break the terms.
 * Google's point is 29 days, not its 30: what is past its time goes that night.
 */
export interface PlaceTerms {
  /** What it suggested for some words */
  suggestions: number | null
  /** A chosen place's point. Its name, town and region are kept only where `suggestions` are */
  points: number | null
  /** Minutes and km between two points */
  roads: number | null
  /** The phone may remember the place, in the company's words, and our own map may show it. Google allows neither, Mapbox not the first */
  onPhone: boolean
}
export const PLACE_TERMS: Record<PlaceProviderId, PlaceTerms> = {
  builtin: { suggestions: null, points: null, roads: null, onPhone: true },
  osm: { suggestions: null, points: null, roads: null, onPhone: true },
  mapbox: { suggestions: 0, points: 0, roads: 0, onPhone: false },
  google: { suggestions: 0, points: 29, roads: 0, onPhone: false }
}

/** Who hears what is typed, named in the privacy notice (null: nobody but us), and the credit its terms ask to see under its places */
export const PLACE_COMPANY_IDS = ['osm', 'geoapify', 'mapbox', 'google'] as const
export type PlaceCompanyId = typeof PLACE_COMPANY_IDS[number]
export const PLACE_COMPANIES: Record<PlaceCompanyId, { name: string | null, credit: string }> = {
  osm: { name: null, credit: '© OpenStreetMap contributors' },
  geoapify: { name: 'Geoapify', credit: 'Powered by Geoapify © OpenStreetMap contributors' },
  mapbox: { name: 'Mapbox', credit: '© Mapbox © OpenStreetMap' },
  google: { name: 'Google', credit: 'Google Maps' }
}

/** What a guest's page needs to know of it: never the key, nor why it is off */
export interface PlacesNow { /** What is typed is looked up on the server; off, everything is worked out on the phone */ on: boolean, provider: PlaceProviderId, /** Which of `PLACE_COMPANIES`: the page sends it back with each question, and only the one the guest was told of is asked */ company: PlaceCompanyId | null, /** The company that hears it; null: our own copy of OpenStreetMap, or nobody */ name: string | null, credit: string | null }
export const PLACES_OFF: PlacesNow = { on: false, provider: 'builtin', company: null, name: null, credit: null }

/** A GhanaPost GPS address: GA-183-8164, typed with or without its dashes. Two letters (a region, a district; the second may be a digit), then three or four digits, then four */
export const ghanaPostCode = (typed: string): string | null => {
  const m = /^\s*([a-z][a-z0-9])[\s-]*(\d{3,4})[\s-]*(\d{4})\s*$/i.exec(typed)
  return m ? `${m[1]!.toUpperCase()}-${m[2]}-${m[3]}` : null
}

/** What was typed, tidied: one space between words, at most 80 characters */
export const tidyTyped = (typed: string): string => typed.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 80)

/** To about a kilometre, as a guest's own place always is (D382), so a start on the road says no more than an area */
export const roughly = (p: MapPoint): MapPoint => ({ lat: Math.round(p.lat * 100) / 100, lng: Math.round(p.lng * 100) / 100 })
/** To about 100 metres: stops at one place are one road, asked for and paid for once */
export const nearlySame = (p: MapPoint): MapPoint => ({ lat: Math.round(p.lat * 1000) / 1000, lng: Math.round(p.lng * 1000) / 1000 })
export const pointKey = (p: MapPoint): string => `${p.lat},${p.lng}`
export const isPoint = (lat: unknown, lng: unknown): boolean => typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
