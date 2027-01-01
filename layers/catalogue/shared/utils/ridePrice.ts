/**
 * What a trip from one place to another costs in one car (#1121, D531, D532),
 * pure and unit-tested (tests/unit/catalogue/ride-price.test.ts). The owner
 * says each car's one way of pricing (fleet.ts, D528) and, once for all its
 * cars, where they start, how far they go, what share of the empty kilometres
 * the guest pays, and fixed prices for routes. Amounts here are what the
 * owner is paid, in pesewas; the guest's price is worked out from it on the
 * server (D35). docs/code/98-ride-prices.md
 */
import { formatCedis } from './money'
import { straightKm } from './nearYou'
import type { CarNeeds, CountryAreas, VehiclePrice } from './fleet'
import type { MapPoint } from './places'
import { fuelOf, type RideRules } from './ridePriceRules'
import type { VehicleKind } from './vehicles'

/** A town from our own list: a map company's answers may not be kept (docs/code/79-places.md) */
export interface RidePlace extends MapPoint { id: string, name: string, region: string | null }
export const EMPTY_SHARES = [0, 50, 100] as const
export type EmptyShare = typeof EMPTY_SHARES[number]
/** One price one way, for each sort of car the owner has: a type and its seats */
export interface RoutePrice { type: string, seats: number, pesewas: number }
export interface RideRoute { from: RidePlace, to: RidePlace, bothWays: boolean, prices: RoutePrice[] }
export interface RideTerms {
  base: RidePlace
  /** By road from the base: to the pick-up, and to where the trip ends */
  reachKm: number
  /** Percent of the car's own kilometre the guest pays while it is empty: on the way to them, and home */
  comePercent: EmptyShare
  homePercent: EmptyShare
  routes: RideRoute[]
}

/** Kilometres by road: base to pick-up, the trip, and from where it ends back to base */
export interface RideRoads { out: number, trip: number, home: number }
export interface RideTrip { from: MapPoint & { region: string | null, town: string | null }, to: MapPoint & { region: string | null, town: string | null }, roads: RideRoads, /** The car waits this long and brings them back; null: one way */ waitHours: number | null }
export interface RideCar { type: string, seats: number, price: VehiclePrice }

export type RideLegKind = 'come' | 'guest' | 'wait' | 'return' | 'home'
export interface RideLeg { kind: RideLegKind, /** Of the road; hours for a wait */ amount: number, pesewas: number }
export interface RideSum {
  /** What the owner is paid, whole cedis */
  pesewas: number
  how: 'route' | 'km' | 'meter' | 'day'
  legs: RideLeg[]
  /** The owner's least for a trip, which the kilometres didn't reach */
  least: boolean
  /** What the kilometres came to, where a fixed price won */
  byKmPesewas: number | null
}
export type NoRide = 'too_far' | 'same_place' | 'no_wait' | 'no_day_price' | 'no_driver'
export type RideAnswer = { ok: true, sum: RideSum } | { ok: false, why: NoRide, /** Which place is too far, and how far */ place?: 'from' | 'to', km?: number }

/**
 * What a booking keeps of its trip. A point, a place's own name and the road
 * are there only where whoever gave them lets us keep them: ours and
 * OpenStreetMap's (`PLACE_TERMS`). What the guest typed is their own words.
 */
export interface BookedPlace { name: string, lat: number | null, lng: number | null, region: string | null, town: string | null }
export interface BookedTrip {
  from: BookedPlace
  to: BookedPlace
  roads: RideRoads & { /** Who measured it */ by: 'builtin' | 'osm', /** Minutes, each part */ minutes: RideRoads }
  waitHours: number | null
  how: RideSum['how']
  legs: RideLeg[]
  /** Our estimate of the guest's own fuel a car (D532): beside the price, never in it */
  fuelPesewas: number | null
}

const cedi = (pesewas: number) => Math.round(pesewas / 100) * 100

/** Under a kilometre apart is no trip */
const SAME_KM = 1

/** The fixed price for these two places and this sort of car: the route whose ends are nearest, if both are near enough */
export function routePriceOf(routes: RideRoute[], car: Pick<RideCar, 'type' | 'seats'>, from: MapPoint, to: MapPoint, routeKm: number): number | null {
  let best: { off: number, pesewas: number } | null = null
  for (const r of routes) {
    const price = r.prices.find(p => p.type === car.type && p.seats === car.seats)
    if (!price) continue
    for (const [a, b] of [{ from: r.from, to: r.to }, ...(r.bothWays ? [{ from: r.to, to: r.from }] : [])].map(w => [w.from, w.to] as const)) {
      const [x, y] = [straightKm(a, from), straightKm(b, to)]
      if (x <= routeKm && y <= routeKm && (!best || x + y < best.off)) best = { off: x + y, pesewas: price.pesewas }
    }
  }
  return best?.pesewas ?? null
}

const plainName = (s: string) => s.toLowerCase().replace(/\s+region$/, '').trim()
/** Is a place in an area a car is priced by: a region by its name, a city by its name or by how near its middle is */
export function inArea(place: RideTrip['from'], area: string, areas: CountryAreas | undefined, middle: MapPoint | null, cityKm: number): boolean {
  const same = (s: string | null) => !!s && plainName(s) === plainName(area)
  if (areas?.cities.includes(area)) return same(place.town) || (!!middle && straightKm(place, middle) <= cityKm)
  return same(place.region)
}

/**
 * What one car costs for one trip. A fixed price wins, for one way: there and
 * back is one drive, and goes by the kilometre (Josh, 1 Jan 2027). A day's
 * hire costs its day, whatever the kilometres, inside its area only when both
 * ends are.
 */
export function ridePrice(car: RideCar, trip: RideTrip, terms: RideTerms, o: { rules: RideRules, needs: Pick<CarNeeds, 'selfDrive'>, areas: CountryAreas | undefined, /** The middle of the area a day's hire is priced by, when it is a city we know */ middle: MapPoint | null }): RideAnswer {
  const { price: p } = car
  const { out, trip: km, home } = trip.roads
  if (straightKm(trip.from, trip.to) < SAME_KM) return { ok: false, why: 'same_place' }
  // Home from where the trip ends is how far that is from the base, whichever way it is driven
  if (out > terms.reachKm) return { ok: false, why: 'too_far', place: 'from', km: out }
  if (home > terms.reachKm) return { ok: false, why: 'too_far', place: 'to', km: home }
  const wait = trip.waitHours

  if (p.mode === 'day') {
    if (p.driver === 'never' && !o.needs.selfDrive) return { ok: false, why: 'no_driver' }
    const inside = [trip.from, trip.to].every(x => inArea(x, p.area, o.areas, o.middle, o.rules.cityKm))
    const day = inside ? p.insidePesewas : p.outsidePesewas
    if (day == null) return { ok: false, why: 'no_day_price' }
    // The driver is always in it while guests may not drive, and a trip is driven for them
    const pesewas = day + (p.driver === 'optional' ? p.driverPesewas ?? 0 : 0)
    return { ok: true, sum: { pesewas, how: 'day', legs: [], least: false, byKmPesewas: null } }
  }

  if (wait != null && !p.waitPesewas) return { ok: false, why: 'no_wait' }
  const start = p.mode === 'meter' ? p.startPesewas : 0
  // Waiting, it goes home from where it picked them up
  const back = wait == null ? home : out
  const legs: RideLeg[] = [
    { kind: 'come', amount: out, pesewas: out * p.kmPesewas * terms.comePercent / 100 },
    { kind: 'guest', amount: km, pesewas: start + km * p.kmPesewas },
    ...(wait == null ? [] : [{ kind: 'wait' as const, amount: wait, pesewas: wait * p.waitPesewas! }, { kind: 'return' as const, amount: km, pesewas: km * p.kmPesewas }]),
    { kind: 'home', amount: back, pesewas: back * p.kmPesewas * terms.homePercent / 100 }
  ]
  const sum = cedi(legs.reduce((n, l) => n + l.pesewas, 0))
  const byKm = p.mode === 'km' ? Math.max(sum, p.leastPesewas) : sum
  const shown = legs.map(l => ({ ...l, pesewas: Math.round(l.pesewas) }))
  const fixed = wait == null ? routePriceOf(terms.routes, car, trip.from, trip.to, o.rules.routeKm) : null
  return { ok: true, sum: fixed != null
    ? { pesewas: fixed, how: 'route', legs: shown, least: false, byKmPesewas: byKm }
    : { pesewas: byKm, how: p.mode, legs: shown, least: byKm > sum, byKmPesewas: null } }
}

/** The least any trip in one of these cars can come to for its owner: for "from", never for a booking */
export function leastOfCars(cars: RideCar[], routes: RideRoute[], selfDrive: boolean): number | null {
  const least = cars.flatMap(({ type, seats, price: p }) => {
    if (p.mode !== 'day') return [p.mode === 'km' ? p.leastPesewas : p.startPesewas, ...routes.flatMap(r => r.prices).filter(x => x.type === type && x.seats === seats).map(x => x.pesewas)]
    if (p.driver === 'never' && !selfDrive) return []
    return [p.insidePesewas, p.outsidePesewas].filter((x): x is number => x != null).map(x => x + (p.driver === 'optional' ? p.driverPesewas ?? 0 : 0))
  })
  return least.length ? Math.min(...least) : null
}

/**
 * Our own estimate of the fuel a guest pays for on a day's hire, there and
 * back, to the cedi; null where fuel is in the price. Said beside a price,
 * never in it: nobody is charged or paid it (Josh, 1 Jan 2027, D532).
 */
export function fuelEstimate(price: VehiclePrice, kind: VehicleKind, tripKm: number, dayFuel: string, rules: RideRules): number | null {
  if (price.mode !== 'day' || dayFuel === 'owner') return null
  const { litres, litrePesewas } = fuelOf(kind, rules)
  return cedi(2 * tripKm / 100 * litres * litrePesewas)
}

/** What stops a product priced by the trip from going on sale while the switch is off */
export const TRIPS_OFF = 'Selling rides by the trip is off in System → Cars for hire'

export function noRideWords(a: Extract<RideAnswer, { ok: false }>, o: { from: string, to: string, base: string, reachKm: number }): string {
  const place = a.place === 'from' ? o.from : o.to
  return {
    too_far: `Guests won't be offered this. ${place} is ${Math.round(a.km ?? 0)} km from ${o.base}, and your cars go up to ${o.reachKm} km.`,
    same_place: 'Choose two different places.',
    no_wait: 'This car doesn\'t wait: it has no price for an hour of waiting.',
    no_day_price: 'This car has no price for a day there, so it isn\'t offered.',
    no_driver: 'Only hired without a driver, so it isn\'t offered for a trip yet.'
  }[a.why]
}

// ---- What an owner may save

const MOST_PESEWAS = 100_000_000
const whole = (n: unknown, from: number, to: number) => Number.isInteger(n) && (n as number) >= from && (n as number) <= to
/** Two routes that say the same two places */
const routeKey = (r: Pick<RideRoute, 'from' | 'to'>) => `${r.from.id} ${r.to.id}`

/** Why what an owner says its trips cost can't be kept, or null */
export function rideTermsProblem(t: RideTerms, rules: RideRules): string | null {
  if (!t.base?.id) return 'Say where your cars start from.'
  if (!whole(t.reachKm, 1, rules.mostReachKm)) return `Say how far they go, from 1 to ${rules.mostReachKm} km.`
  if (!EMPTY_SHARES.includes(t.comePercent) || !EMPTY_SHARES.includes(t.homePercent)) return 'Choose what the guest pays while the car is empty.'
  if (t.routes.length > rules.mostRoutes) return `Keep at most ${rules.mostRoutes} fixed prices.`
  const seen = new Set<string>()
  for (const r of t.routes) {
    const name = `${r.from.name} to ${r.to.name}`
    if (straightKm(r.from, r.to) < SAME_KM) return 'A fixed price is between two different places.'
    if (!r.prices.length) return `Give a price for ${name}, or take the route off.`
    if (r.prices.some(p => !whole(p.pesewas, 1, MOST_PESEWAS))) return `A price for ${name} must be more than nothing.`
    if (new Set(r.prices.map(p => `${p.type} ${p.seats}`)).size !== r.prices.length) return `${name} has two prices for one sort of car.`
    for (const key of [routeKey(r), ...(r.bothWays ? [routeKey({ from: r.to, to: r.from })] : [])]) {
      if (seen.has(key)) return `${name} is on your list twice.`
      seen.add(key)
    }
  }
  return null
}

const SHARE_WORDS: Record<EmptyShare, string> = { 0: 'nothing', 50: 'half', 100: 'all of it' }
/** What changed, a line each, for whoever says yes and for its history */
export function rideTermsChanges(before: RideTerms | null, after: RideTerms, typeName: (key: string) => string): string[] {
  const out: string[] = []
  const say = (label: string, a: string | undefined, b: string) => {
    if (a !== b) out.push(a === undefined ? `${label}: ${b}` : `${label}: ${a} becomes ${b}`)
  }
  say('Starts from', before?.base.name, after.base.name)
  say('Goes up to', before ? `${before.reachKm} km` : undefined, `${after.reachKm} km`)
  say('Empty on the way to the guest', before ? SHARE_WORDS[before.comePercent] : undefined, SHARE_WORDS[after.comePercent])
  say('Empty on the way home', before ? SHARE_WORDS[before.homePercent] : undefined, SHARE_WORDS[after.homePercent])
  const routeWords = (r: RideRoute) => `${r.prices.map(p => `${typeName(p.type)}, ${p.seats} seats ${formatCedis(p.pesewas)}`).join('; ')}${r.bothWays ? ', both ways' : ', this way only'}`
  const was = new Map((before?.routes ?? []).map(r => [routeKey(r), r]))
  for (const r of after.routes) {
    const old = was.get(routeKey(r))
    was.delete(routeKey(r))
    say(`${r.from.name} to ${r.to.name}`, old && routeWords(old), routeWords(r))
  }
  for (const r of was.values()) out.push(`${r.from.name} to ${r.to.name}: no fixed price any more`)
  return out
}
export const sameRideTerms = (a: RideTerms | null, b: RideTerms | null) => a === b || (!!a && !!b && !rideTermsChanges(a, b, k => k).length)

/** A route's sorts of car, from the owner's own: one for each type and seats priced by distance or on a meter */
export function routeCars(cars: { type: string, seats: number, price: VehiclePrice | null }[]): { type: string, seats: number }[] {
  const out = new Map<string, { type: string, seats: number }>()
  for (const c of cars) if (c.price && c.price.mode !== 'day') out.set(`${c.type} ${c.seats}`, { type: c.type, seats: c.seats })
  return [...out.values()].sort((a, b) => a.seats - b.seats || a.type.localeCompare(b.type))
}
