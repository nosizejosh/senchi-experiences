/**
 * Near you, anywhere (#131, D182): starting places, travel time by road, and
 * the bands the /near pages group things in. Pure functions, unit-tested in
 * tests/unit/catalogue/near-you.test.ts.
 *
 * Travel time is an estimate from our own small model, not a maps service:
 * the straight distance times a road factor, at an average speed, plus time
 * to get out of town. It is shown rounded ("about 1 h 40"), never to the
 * minute, and pages say it is an estimate.
 */
import { ROAD_DEFAULTS, type RoadRules } from './plannerDefaults'

/**
 * Where the guest starts: a place they chose (with its slug when it has a
 * /near page), or a spot from their phone or the map (`found`), named by the
 * nearest town we know and how many kilometres that is (#889, D382). `spot`: a
 * landmark, a hotel or an address, not a town. `visit`: a map company's own
 * words and point, which its terms keep to this visit and off our own map: the
 * phone remembers the nearest town on our list instead (#1270, D467). `told`: with
 * `found`, the map company the sheet named when they tapped, so the only one
 * that may be asked for the road from there.
 */
export interface NearFrom { slug: string | null, name: string, lat: number, lng: number, found?: true, km?: number | null, spot?: true, visit?: true, told?: string }
/** What a spot is called when no town we know is near it */
export const UNNAMED = 'your area'
/** The chip: "Near Tema", "Near Dodowa, 7 km out" from `outKm` on, "From Tema" when they chose it */
export const placeWords = (f: NearFrom, outKm: number): string =>
  !f.found || f.name === UNNAMED ? `From ${f.name}` : `Near ${f.name}${f.km != null && f.km >= outKm ? `, ${f.km} km out` : ''}`
/** Inside a sentence: "You, near Tema", "You, in Tema" */
export const startWords = (f: NearFrom): string => `${f.found && f.name !== UNNAMED ? 'near' : f.spot || f.slug === AIRPORT_SLUG ? 'at' : 'in'} ${f.name}`
/** The starting place as the phone kept it, or null for anything else in its place */
export function keptPlace(raw: string | null): NearFrom | null {
  let v: Record<string, unknown> | null
  try {
    v = JSON.parse(raw ?? 'null')
  }
  catch { return null }
  const spot = v && typeof v === 'object' ? roundSpot(v.lat, v.lng) : null
  if (!v || !spot) return null
  const at = startPlace(typeof v.slug === 'string' ? v.slug : null)
  // A place they chose is on a public list, so it comes back exact, and so do its times
  if (at) return { slug: at.slug, name: at.name, lat: at.lat, lng: at.lng }
  if (!roadReaches(spot)) return null
  // Kept before places had names (#889): "where you are"
  const old = typeof v.name !== 'string' || v.name === 'where you are'
  if (!old && v.found !== true) return { slug: null, name: (v.name as string).slice(0, 40), lat: Number(v.lat), lng: Number(v.lng), ...(v.spot === true ? { spot: true as const } : {}) }
  return { slug: null, name: old ? UNNAMED : (v.name as string).slice(0, 40), ...spot, found: true, km: typeof v.km === 'number' && v.km >= 0 ? Math.round(v.km) : null, ...(typeof v.told === 'string' && /^[a-z]{1,20}$/.test(v.told) ? { told: v.told } : {}) }
}
/** Close enough to drive from: Ghana and its neighbours' near sides (Abidjan to Cotonou, up to Ouagadougou). From London a time by road means nothing */
export const roadReaches = (p: { lat: number, lng: number }) => p.lat > 4 && p.lat < 12.6 && p.lng > -4.5 && p.lng < 2.6

/** A start the guest chose by name; null where Near me or the map put them. What goes with the words they type, to put the nearest first */
export const chosenStart = (f: NearFrom | null): { lat: number, lng: number } | null => f && !f.found ? { lat: f.lat, lng: f.lng } : null
/**
 * The start the road may be asked from (#1270, D467, D468): one chosen by
 * name, or where Near me or the map put them, already to about a kilometre,
 * but only when `company` is the one the sheet named as they tapped. A place
 * kept from before, or from under another company, stays on the phone.
 */
export const roadStart = (f: NearFrom | null, company: string | null): { lat: number, lng: number } | null =>
  chosenStart(f) ?? (f && company && f.told === company ? { lat: f.lat, lng: f.lng } : null)

/** The regions the starting places are in (#540, D262) */
export type Region = 'Greater Accra' | 'Eastern' | 'Ashanti' | 'Volta'

export interface StartPlace { slug: string, name: string, lat: number, lng: number, region: Region, airport?: boolean }

/**
 * The places a guest can start from by name; also the /near/<slug> pages.
 * Each names its region (#540, D262). A place is added, with its /near page,
 * when a host or partner there joins, by pull request.
 */
export const START_PLACES: StartPlace[] = [
  { slug: 'accra', name: 'Accra', lat: 5.6037, lng: -0.187, region: 'Greater Accra' },
  { slug: 'tema', name: 'Tema', lat: 5.6698, lng: -0.0166, region: 'Greater Accra' },
  { slug: 'kotoka-airport', name: 'Kotoka airport', lat: 5.6052, lng: -0.1668, region: 'Greater Accra', airport: true },
  { slug: 'kumasi', name: 'Kumasi', lat: 6.6885, lng: -1.6244, region: 'Ashanti' },
  { slug: 'koforidua', name: 'Koforidua', lat: 6.094, lng: -0.2591, region: 'Eastern' },
  { slug: 'ho', name: 'Ho', lat: 6.6008, lng: 0.4713, region: 'Volta' }
]

/** The airport, where a pick-up starts and Homecoming begins (#540, D262) */
export const AIRPORT_SLUG = 'kotoka-airport'
/** The occasion that starts at the airport when the guest hasn't chosen a place */
export const HOMECOMING_THEME = 'diaspora-homecoming'
/** Where the guest's starting place is kept on the phone (#131) */
export const NEAR_FROM_KEY = 'senchi:near-from'

/** Is this plan starting from the airport: the guest chose it, or Homecoming with no place chosen (#540, D262) */
export const startsAtAirport = (chosenSlug: string | null | undefined, chosen: boolean, theme: string) =>
  chosen ? chosenSlug === AIRPORT_SLUG : theme === HOMECOMING_THEME

/** What the /near pages list: things to go to, not add-ons or transfers (they come with a booking) */
export const NEAR_KINDS = ['experience', 'meal', 'day_pass', 'stay_night']
export const startPlace = (slug: string | null | undefined) => START_PLACES.find(p => p.slug === slug) ?? null
/** In Accra or close by, whatever the town is called (Osu, Legon, Madina): `accraKm` in System → Planner */
export const inAccra = (p: { lat: number, lng: number }, accraKm: number) => straightKm(p, startPlace('accra')!) <= accraKm
/** The Friday line only where it's true: leaving Accra, or Tema */
export const leavesAccra = (p: { lat: number, lng: number }, accraKm: number) => inAccra(p, accraKm) || straightKm(p, startPlace('tema')!) <= accraKm

/** Kilometres between two points on the earth (haversine) */
export function straightKm(a: { lat: number, lng: number }, b: { lat: number, lng: number }): number {
  const r = (d: number) => d * Math.PI / 180
  const dLat = r(b.lat - a.lat)
  const dLng = r(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

/**
 * Estimated minutes by road; a place within a kilometre takes none. The road
 * is about 1.3 times the straight line at 70 km/h, plus 10 minutes to get
 * going (System → Planner, #661, D275: `road`, sent with each page).
 */
export function travelMinutes(from: { lat: number, lng: number }, to: { lat: number, lng: number }, road: RoadRules = ROAD_DEFAULTS): number {
  const km = straightKm(from, to)
  if (km < 1) return 0
  return Math.round(road.startMinutes + (km * road.roadFactorPercent / 100 / road.roadKmh) * 60)
}

/**
 * The minutes a guest is shown: to 5 under an hour, to 10 above. The words,
 * the bands and "How far will you go?" all use this, so "about 1 h" is never
 * left out of "1 h".
 */
export function shownMinutes(minutes: number): number {
  if (minutes < 5) return 0
  const five = Math.max(5, Math.round(minutes / 5) * 5)
  return five < 60 ? five : Math.round(minutes / 10) * 10
}

/** "about 25 min", "about 1 h 40": never to the minute */
export function travelWords(minutes: number): string {
  const m = shownMinutes(minutes)
  if (m === 0) return 'right here'
  if (m < 60) return `about ${m} min`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return `about ${h} h${rest ? ` ${rest}` : ''}`
}

export type TravelBand = 'hour' | 'two' | 'three' | 'night'
export const BAND_TITLES: Record<TravelBand, string> = { hour: 'Under 1 hour', two: '1 to 2 hours', three: '2 to 3 hours', night: 'Worth a night' }

/** The /near pages' bands: a stay, or anything over 3 hours, is worth a night */
export function travelBand(minutes: number, kind: string | null): TravelBand {
  minutes = shownMinutes(minutes)
  if (kind === 'stay_night' || minutes > 180) return 'night'
  if (minutes < 60) return 'hour'
  if (minutes <= 120) return 'two'
  return 'three'
}

/**
 * A spot from the phone, kept to about a kilometre (2 decimals) so the exact
 * place is never kept; null for something that isn't a place.
 */
export function roundSpot(lat: unknown, lng: unknown): { lat: number, lng: number } | null {
  const a = Number(lat)
  const b = Number(lng)
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return null
  return { lat: Math.round(a * 100) / 100, lng: Math.round(b * 100) / 100 }
}

/** Sorts things by travel time from a place, closest first; things with no place go last, in their order. `known`: minutes by the real road, by slug, where the place service gave them (#1270, D467) */
export function byTravel<T extends { slug?: string, place?: { lat: number, lng: number } | null }>(items: T[], from: { lat: number, lng: number }, road: RoadRules = ROAD_DEFAULTS, known: Record<string, number> = {}): Array<T & { minutes: number | null }> {
  return items
    .map((x, i) => ({ ...x, minutes: x.place ? known[x.slug ?? ''] ?? travelMinutes(from, x.place, road) : null, i }))
    .sort((a, b) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity) || a.i - b.i)
    .map(({ i: _i, ...x }) => x as T & { minutes: number | null })
}

/** Hours from Ghana time (GMT all year) for a time zone, on a day; 0 when it can't be told */
export function hoursFromGhana(timeZone: string | null | undefined, date: Date): number {
  if (!timeZone) return 0
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', day: '2-digit' }).formatToParts(date)
    const get = (t: string) => Number(parts.find(p => p.type === t)?.value)
    let diff = (get('hour') * 60 + get('minute')) - (date.getUTCHours() * 60 + date.getUTCMinutes())
    const dayDiff = get('day') - date.getUTCDate()
    if (dayDiff === 1 || dayDiff < -1) diff += 1440
    else if (dayDiff === -1 || dayDiff > 1) diff -= 1440
    return Math.round(diff / 30) / 2
  }
  catch {
    return 0
  }
}

/** "London is 1 hour ahead", "New York is 5 hours behind"; null when it's the same as Ghana */
export function clockWords(place: string, hours: number): string | null {
  if (!hours) return null
  const n = Math.abs(hours)
  return `${place} is ${n} ${n === 1 ? 'hour' : 'hours'} ${hours > 0 ? 'ahead' : 'behind'}`
}

/**
 * The booking page's line for a guest abroad: how far their clock is from
 * Ghana's over the trip's days; both ends when a clock change falls inside
 * (late March, late October). Null at home or in a zone that matches Ghana.
 */
export function tripClockNote(timeZone: string | null | undefined, dates: Array<string | null | undefined>, dayWords: (iso: string) => string): string | null {
  const days = [...new Set(dates.filter((d): d is string => !!d))].sort()
  if (!days.length) return null
  const at = (d: string) => hoursFromGhana(timeZone, new Date(`${d}T12:00:00Z`))
  const where = (h: number) => clockWords('Your clock', h)?.replace('Your clock is ', '') ?? 'the same as Ghana'
  const first = at(days[0]!)
  const last = at(days.at(-1)!)
  if (first !== last) return `Where you are, the clocks change during the trip: ${where(first)} on ${dayWords(days[0]!)}, ${where(last)} on ${dayWords(days.at(-1)!)}.`
  return first ? `Where you are, it is ${where(first)} ${days.length > 1 ? 'on those days' : 'on the day'}.` : null
}
