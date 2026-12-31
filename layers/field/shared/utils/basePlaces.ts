/**
 * Starter places (#1306, D482): PlacesGH's open data as we keep it, and what
 * a scout is shown of it. Pure, shared by the server and the phone;
 * unit-tested in tests/unit/field/base-places.test.ts.
 */
import { distanceMetres } from '../../../booking/shared/utils/liveDay'
import { namesAlike } from './atlas'
import type { BaseRules } from './baseRules'
import type { Pin } from './scouts'

/** What scouts look for, in three groups, each shown or not by a setting. `category` is the kind we suggest for a prospect; null: the scout says */
export const BASE_GROUPS = { sights: 'Sights and culture', stays: 'Places to stay', markets: 'Markets and event spaces' } as const
export type BaseGroup = keyof typeof BASE_GROUPS
export const BASE_KINDS: Record<string, { word: string, group: BaseGroup, category: string | null }> = {
  'tourism.attraction': { word: 'Sight', group: 'sights', category: null },
  'tourism.heritage': { word: 'Heritage site', group: 'sights', category: 'culture' },
  'tourism.museum': { word: 'Museum', group: 'sights', category: 'culture' },
  'tourism.park': { word: 'Park', group: 'sights', category: 'nature' },
  'tourism.beach': { word: 'Beach', group: 'sights', category: 'nature' },
  'culture.arts_centre': { word: 'Arts centre', group: 'sights', category: 'culture' },
  'culture.theatre': { word: 'Theatre', group: 'sights', category: 'culture' },
  'culture.cinema': { word: 'Cinema', group: 'sights', category: 'culture' },
  'tourism.hotel': { word: 'Hotel', group: 'stays', category: 'stay' },
  'tourism.guest_house': { word: 'Guest house', group: 'stays', category: 'stay' },
  'tourism.resort': { word: 'Resort', group: 'stays', category: 'stay' },
  'shopping.market': { word: 'Market', group: 'markets', category: null },
  'business.event_space': { word: 'Event space', group: 'markets', category: null }
}
export const baseKindsShown = (rules: Pick<BaseRules, BaseGroup>) => Object.keys(BASE_KINDS).filter(k => rules[BASE_KINDS[k]!.group] === 'yes')

/** Who it is from, said wherever a row of it is shown (its licence asks) */
export const BASE_CREDIT = {
  words: 'PlacesGH and © OpenStreetMap contributors, under the Open Database Licence (ODbL).',
  links: [{ label: 'PlacesGH', url: 'https://placesgh.dev' }, { label: 'OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' }, { label: 'The licence', url: 'https://opendatacommons.org/licenses/odbl/1-0/' }]
} as const

/** Why a read failed, in our own words: nothing was changed by it */
export const BASE_READ_FAILURES = {
  no_answer: 'PlacesGH didn\'t answer.',
  too_many: 'PlacesGH says we asked too often. Try again tomorrow.',
  odd_answer: 'PlacesGH\'s answer isn\'t in the shape we know. Its list may have changed.',
  too_few: 'PlacesGH\'s list came back less than half as long as ours.',
  not_kept: 'It was read, but couldn\'t be saved.'
} as const
export type BaseReadFailure = keyof typeof BASE_READ_FAILURES

/* ---- a row of theirs ---- */

export interface BasePlaceRow { id: string, name: string, kind: string, lat: number, lng: number, town: string | null, district: string | null, region: string | null, confidence: number, verification: string }
export interface BaseTownRow { id: string, name: string, kind: string, lat: number, lng: number, town: string | null, district: string | null, region: string | null, population: number | null }

type Loose = Record<string, unknown>
const obj = (v: unknown): Loose => v && typeof v === 'object' && !Array.isArray(v) ? v as Loose : {}
const text = (v: unknown, most: number) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) || null : null
const nameOf = (v: unknown) => text(obj(v).name, 120)
/** A point in or just round Ghana; anything else is a slip of theirs */
const pinOf = (v: unknown): Pin | null => {
  const { lat, lng } = obj(v)
  return typeof lat === 'number' && typeof lng === 'number' && lat >= 4 && lat <= 12 && lng >= -4 && lng <= 2 ? { lat, lng } : null
}
const KIND = /^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)*$/

/**
 * One of their places as we keep it; null when it can't be read. What we
 * leave behind on purpose: phone numbers and emails (many are one person's
 * own), photos (each has its own licence), and everything else we don't use.
 */
export function readBasePlace(raw: unknown): BasePlaceRow | null {
  const r = obj(raw)
  const [name, pin, area] = [text(r.name, 200), pinOf(r.location), obj(r.area)]
  if (typeof r.id !== 'string' || !/^gh_pl_[0-9a-z]{12}$/.test(r.id) || !name || !pin || typeof r.category !== 'string' || !KIND.test(r.category)) return null
  return {
    id: r.id, name, kind: r.category, ...pin, town: nameOf(area.locality), district: nameOf(area.district), region: nameOf(area.region),
    confidence: typeof r.confidence === 'number' ? Math.min(1, Math.max(0, r.confidence)) : 0, verification: text(r.verification, 40) ?? 'unverified'
  }
}
export function readBaseTown(raw: unknown): BaseTownRow | null {
  const r = obj(raw)
  const [name, pin] = [text(r.name, 200), pinOf(r.location)]
  if (typeof r.id !== 'string' || !/^gh_lc_[0-9a-z]{12}$/.test(r.id) || !name || !pin || typeof r.type !== 'string' || !KIND.test(r.type)) return null
  return { id: r.id, name, kind: r.type, ...pin, town: nameOf(r.parent), district: nameOf(r.district), region: nameOf(r.region), population: Number.isInteger(r.population) ? r.population as number : null }
}

/* ---- what a scout sees ---- */

/** One place nobody of ours has checked, on the scout's phone */
export interface StarterPlace extends Pin { id: string, name: string, kind: string, town: string | null }

type Named = Pin & { name: string }
/** Metres in a degree of latitude, a little under: a box made with it always holds the circle, and a quick no needs no real sum */
export const DEGREE_METRES = 110_000
/** How near and how alike two are to be one place: the atlas's distance (D453), and a likeness of our own, since here nobody is asked and a neighbour hidden is a lead lost */
export interface SameAs { nearMetres: number, alikePercent: number }
export const samePlace = (a: Named, b: Named, near: SameAs) =>
  Math.abs(a.lat - b.lat) * DEGREE_METRES <= near.nearMetres && distanceMetres(a, b) <= near.nearMetres && namesAlike(a.name, b.name) >= near.alikePercent

/** Those in the areas, nearest an area's middle first, each once, without the ones a scout has found already; `more` when there were too many to send */
export function startersFor<T extends StarterPlace>(rows: T[], areas: Array<Pin & { radiusMetres: number }>, found: Named[], near: SameAs, most: number): { list: T[], more: boolean } {
  const sorted = rows.flatMap((r) => {
    const d = Math.min(...areas.map((a) => { const m = distanceMetres(a, r); return m <= a.radiusMetres ? m : Infinity }))
    return d === Infinity ? [] : [{ r, d }]
  }).sort((x, y) => x.d - y.d || (x.r.id < y.r.id ? -1 : 1))
  const list: T[] = []
  for (const { r } of sorted) {
    if (found.some(f => samePlace(f, r, near)) || list.some(l => samePlace(l, r, near))) continue
    if (list.length === most) return { list, more: true }
    list.push(r)
  }
  return { list, more: false }
}

/** "350 m", "1.2 km", "24 km" */
export const awayWords = (metres: number) => metres < 995 ? `${Math.round(metres / 10) * 10} m` : metres < 9950 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres / 1000)} km`
