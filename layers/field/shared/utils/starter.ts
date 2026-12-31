/**
 * Starter places (#1306, D482, D483): which of the open data's kinds we use,
 * for what, and the rules the scouts' phones, the import and the server share.
 * Pure; unit-tested in tests/unit/field/starter.test.ts.
 */
import { distanceMetres } from '../../../booking/shared/utils/liveDay'
import { isPin, type Pin, type ScoutCategory } from './scouts'

export const PLACE_USES = {
  see: { label: 'Sights and culture', one: 'A sight', help: 'Waterfalls, forts, museums, parks, beaches and arts centres.' },
  stay: { label: 'Places to stay', one: 'Somewhere to stay', help: 'Hotels, guest houses and resorts.' },
  market: { label: 'Markets and event spaces', one: 'A market or event space', help: 'Where people shop and gather.' },
  hospital: { label: 'Hospitals', one: 'A hospital', help: 'Hospitals and polyclinics. Proved ones are offered to Trip days, for the nearest hospital.' },
  help: { label: 'Police, fire and pharmacies', one: 'Police, fire or a pharmacy', help: 'Police and fire stations, ambulance stations and pharmacies.' },
  road: { label: 'On the road', one: 'Fuel or a toilet', help: 'Fuel stations and public toilets.' },
  landmark: { label: 'Landmarks', one: 'A landmark', help: 'Malls, supermarkets and universities: what people name when they say where they are.' },
  town: { label: 'Towns and neighbourhoods', one: 'A town or neighbourhood', help: 'A guest can start from one by typing its name.' }
} as const satisfies Record<string, { label: string, one: string, help: string }>
export type PlaceUse = keyof typeof PLACE_USES
export const isPlaceUse = (v: unknown): v is PlaceUse => typeof v === 'string' && Object.hasOwn(PLACE_USES, v)
/** A business we might sell with: the scout is offered a prospect first */
export const COULD_SELL: readonly PlaceUse[] = ['see', 'stay', 'market']

/**
 * The atlas kind already chosen on a prospect started from a place used for
 * this (#1318, D486): somewhere to stay. Sights and markets could be several
 * kinds, so the scout says. None when it is retired or the phone hasn't heard
 * of it; one somebody added by hand under the name, before we did, counts.
 */
export function kindFor(use: PlaceUse | undefined, categories: ScoutCategory[]): string {
  if (use !== 'stay') return ''
  const offered = categories.filter(c => !c.retired)
  return (offered.find(c => c.key === 'stay') ?? offered.find(c => c.name.toLowerCase() === PLACE_USES.stay.label.toLowerCase()))?.key ?? ''
}

/**
 * The open data's kinds we read, with what each is for and called. A kind that
 * isn't here isn't asked for: schools, churches, mosques, banks, offices and
 * courts are no use to a trip.
 */
export const STARTER_KINDS: Record<string, { use: PlaceUse, what: string }> = {
  'tourism.attraction': { use: 'see', what: 'Sight' }, 'tourism.beach': { use: 'see', what: 'Beach' }, 'tourism.heritage': { use: 'see', what: 'Fort, palace or heritage site' }, 'tourism.museum': { use: 'see', what: 'Museum' }, 'tourism.park': { use: 'see', what: 'Park or reserve' },
  'culture.arts_centre': { use: 'see', what: 'Arts centre' }, 'culture.theatre': { use: 'see', what: 'Theatre' }, 'culture.cinema': { use: 'see', what: 'Cinema' }, 'civic.park': { use: 'see', what: 'Town park or garden' },
  'tourism.hotel': { use: 'stay', what: 'Hotel' }, 'tourism.guest_house': { use: 'stay', what: 'Guest house or lodge' }, 'tourism.resort': { use: 'stay', what: 'Resort' },
  'shopping.market': { use: 'market', what: 'Market' }, 'business.event_space': { use: 'market', what: 'Event space' },
  'health.hospital': { use: 'hospital', what: 'Hospital' }, 'health.polyclinic': { use: 'hospital', what: 'Polyclinic' }, 'health.pharmacy': { use: 'help', what: 'Pharmacy' }, 'emergency.police': { use: 'help', what: 'Police station' }, 'emergency.fire_station': { use: 'help', what: 'Fire station' }, 'emergency.ambulance': { use: 'help', what: 'Ambulance station' },
  'transport.fuel_station': { use: 'road', what: 'Fuel station' }, 'civic.toilet': { use: 'road', what: 'Public toilet' },
  'shopping.mall': { use: 'landmark', what: 'Mall' }, 'shopping.supermarket': { use: 'landmark', what: 'Supermarket' }, 'education.university': { use: 'landmark', what: 'University' }
}
/** What the open data calls a settlement; hamlets are left out, being mostly a few houses nobody types */
export const STARTER_TOWNS: Record<string, string> = { city: 'City', town: 'Town', village: 'Village', suburb: 'Neighbourhood', neighbourhood: 'Neighbourhood', quarter: 'Neighbourhood' }

export interface StarterRow { id: string, use: PlaceUse, what: string, name: string, lat: number, lng: number, town: string | null, region: string | null }

/** The open data's own ids: a place's, or a town's */
export const STARTER_ID = /^gh_(?:pl|lc)_[0-9a-z]{6,20}$/

const text = (v: unknown, most: number): string | null => typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, most) : null
/** Only what the list itself has: `constructor` is a word every object answers to */
const own = <T>(list: Record<string, T>, k: unknown): T | undefined => typeof k === 'string' && Object.hasOwn(list, k) ? list[k] : undefined
export const inGhana = (p: Pin) => p.lat > 4.5 && p.lat < 11.3 && p.lng > -3.4 && p.lng < 1.4
const at = (o: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((v, k) => v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined, o)

/**
 * One of the open data's records as a starter place, or null for one we have
 * no use for. It is a stranger's text: only these few answers are read, each
 * cut to size. Phone numbers, addresses and photos are never kept: a scout
 * asks for those there.
 */
export function starterFrom(kind: 'place' | 'town', v: unknown): StarterRow | null {
  const id = at(v, 'id')
  const name = text(at(v, 'name'), NAME_MOST)
  const pin = at(v, 'location')
  if (typeof id !== 'string' || !STARTER_ID.test(id) || !name || name.length < 2 || !isPin(pin) || !inGhana(pin)) return null
  if (kind === 'town') {
    const what = own(STARTER_TOWNS, at(v, 'type'))
    return what ? { id, use: 'town', what, name, lat: pin.lat, lng: pin.lng, town: text(at(v, 'district', 'name'), 80), region: text(at(v, 'region', 'name'), 40) } : null
  }
  const k = own(STARTER_KINDS, at(v, 'category'))
  if (!k || at(v, 'status') === 'closed') return null
  return { id, ...k, name, lat: pin.lat, lng: pin.lng, town: text(at(v, 'area', 'locality', 'name'), 80), region: text(at(v, 'area', 'region', 'name'), 40) }
}

/** The same in capitals, accents, marks and spaces */
export const plainName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
export const samePlace = (a: Pin & { name: string, use: string }, b: Pin & { name: string, use: string }, metres: number) =>
  a.use === b.use && plainName(a.name) === plainName(b.name) && distanceMetres(a, b) <= metres

/** The ids of rows that are another row again: the first of each stays */
export function doubles(rows: Array<Pin & { id: string, name: string, use: string }>, metres: number): string[] {
  const out: string[] = []
  for (const same of Map.groupBy(rows, r => `${r.use} ${plainName(r.name)}`).values()) {
    const kept: typeof rows = []
    for (const r of same) {
      if (kept.some(k => distanceMetres(k, r) <= metres)) out.push(r.id)
      else kept.push(r)
    }
  }
  return out
}

export const NAME_MOST = 100
export interface PlaceInput extends Pin { name: string, use: string }
/** What a scout saw there, or what to put right */
export function checkPlace(p: PlaceInput): { fields: Pin & { name: string, use: PlaceUse } } | { problem: string } {
  const name = p.name.replace(/\s+/g, ' ').trim()
  if (name.length < 2) return { problem: 'Write its name, as the people there say it.' }
  if (name.length > NAME_MOST) return { problem: `Keep the name under ${NAME_MOST} characters.` }
  if (!isPlaceUse(p.use)) return { problem: 'Choose what it is.' }
  if (!isPin(p)) return { problem: 'Set the pin, standing there.' }
  return { fields: { name, use: p.use, lat: p.lat, lng: p.lng } }
}

/** A starter place as a scout's phone has it */
export interface StarterView extends Pin { id: string, use: PlaceUse, what: string, name: string, town: string | null, areaId: string }
/** One of ours, in an area of theirs */
export interface OurPlaceView extends Pin { id: string, use: PlaceUse, name: string, areaId: string, provedAt: string }
/** What a scout says of a starter place that isn't one to keep */
export const GONE_WHY = { not_there: 'It isn\'t there', have_it: 'We have it already' } as const
export type GoneWhy = keyof typeof GONE_WHY

/** Nearest first from where they stand; without that, as they came */
export function nearestFirst<T extends Pin>(list: T[], me: Pin | null): Array<T & { metres: number | null }> {
  const out = list.map(p => ({ ...p, metres: me ? distanceMetres(me, p) : null }))
  return me ? out.sort((a, b) => a.metres! - b.metres!) : out
}
