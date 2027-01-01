import { eq, inArray } from 'drizzle-orm'
import { organization, rideTerms } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { feeRate, PAYSTACK_RULES } from '../../../booking/shared/utils/termsFeesRules'
import { carGoes, typeOf, type VehiclePrice } from '../../shared/utils/fleet'
import { guestPricePesewas } from '../../shared/utils/pricing'
import { fuelEstimate, ridePrice, type BookedTrip, type NoRide, type RideAnswer } from '../../shared/utils/ridePrice'
import { RIDE_RULES } from '../../shared/utils/ridePriceRules'
import { VEHICLES, vehicleOf } from '../../shared/utils/vehicles'
import { fleetCars } from './fleetSale'
import { fleetSettings } from './fleetStore'
import { areaMiddle, rideRoads, tripPlace, type MeasuredRoads } from './ridePriceRoads'

/**
 * The price of a trip for a product sold from its owner's cars (#1121, D531),
 * for the quote engine: the same sum shows the price and charges it. The
 * request says only which places and how long to wait; the cars, their prices
 * and the road are read here.
 */
export interface TripAsk { from: string, to: string, waitHours?: number }
export interface RideStop { slug: string, supplierOrganizationId: string, vehicle: string | null, seats: number, markupPercent: number, guests: number, date: string, ask: TripAsk | null, /** A booking's own, as it was measured: a move never measures again */ kept: BookedTrip | null }
export type PricedRide = { ok: true, /** What the owner is paid a car */ netPesewas: number, guestPesewas: number, trip: BookedTrip } | { ok: false, note: string }

const WHY: Record<NoRide | 'no_trip' | 'no_terms' | 'no_car', string> = {
  no_trip: 'Say where from and where to',
  no_terms: 'This owner hasn\'t said what a trip costs yet',
  no_car: 'Not enough cars for everyone that day',
  too_far: 'Further than these cars go',
  same_place: 'Choose two different places',
  no_wait: 'This car doesn\'t wait',
  no_day_price: 'This car doesn\'t go there',
  no_driver: 'Not hired for a trip yet'
}

export async function priceRides(stops: RideStop[]): Promise<Map<string, PricedRide>> {
  const out = new Map<string, PricedRide>()
  if (!stops.length) return out
  const db = getAdminDB()
  const owners = [...new Set(stops.map(s => s.supplierOrganizationId))]
  const [rules, pay, cars, rows] = await Promise.all([
    rulesNow(RIDE_RULES), rulesNow(PAYSTACK_RULES), fleetCars(db, owners),
    db.select({ org: organization, terms: rideTerms.terms }).from(organization).leftJoin(rideTerms, eq(rideTerms.organizationId, organization.id)).where(inArray(organization.id, owners))
  ])
  // Off, nothing new is priced; a booking already made can still be moved
  if (rules.sellTrips !== 'yes' && stops.some(s => !s.kept)) throw createError({ statusCode: 409, statusMessage: 'Rides priced by the trip aren\'t open yet.' })
  const found = new Map<string, Awaited<ReturnType<typeof tripPlace>>>()
  const placeOf = async (id: string) => {
    if (!found.has(id)) found.set(id, await tripPlace(id))
    const p = found.get(id)
    if (!p) throw createError({ statusCode: 400, statusMessage: 'I can\'t find one of those places now. Choose it again.' })
    return p
  }
  for (const s of stops) {
    const no = (why: keyof typeof WHY) => out.set(s.slug, { ok: false, note: WHY[why] })
    const owner = rows.find(r => r.org.id === s.supplierOrganizationId)
    const terms = owner?.terms
    if (!s.ask && !s.kept) { no('no_trip'); continue }
    if (!owner || !terms) { no('no_terms'); continue }
    if (s.ask?.waitHours && s.ask.waitHours > rules.mostWaitHours) throw createError({ statusCode: 400, statusMessage: `A car waits ${rules.mostWaitHours} hours at most.` })
    const settings = await fleetSettings(owner.org)

    let measured: MeasuredRoads, ends: { from: Parameters<typeof ridePrice>[1]['from'], to: Parameters<typeof ridePrice>[1]['to'] }, keep: Pick<BookedTrip, 'from' | 'to'>
    if (s.kept) {
      const { by, minutes, ...roads } = s.kept.roads
      measured = { roads, minutes, by }
      // A company's point isn't kept: the middle of the town it is in stands for it, for a fixed price and a city
      const point = (p: BookedTrip['from']) => { const at = p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : areaMiddle(p.town ?? '') ?? { lat: Number.NaN, lng: Number.NaN }; return { lat: at.lat, lng: at.lng, region: p.region, town: p.town } }
      ends = { from: point(s.kept.from), to: point(s.kept.to) }
      keep = { from: s.kept.from, to: s.kept.to }
    }
    else {
      const [from, to] = [await placeOf(s.ask!.from), await placeOf(s.ask!.to)]
      measured = await rideRoads(terms.base, from.place, to.place)
      ends = { from: from.place, to: to.place }
      keep = { from: from.keep, to: to.keep }
    }
    const waitHours = s.kept ? s.kept.waitHours : s.ask!.waitHours ?? null

    // Cars a guest would see as the same thing are one price (D527). The lowest that has enough for everyone
    const need = Math.ceil(s.guests / s.seats)
    const shape = vehicleOf(s.vehicle)
    const groups = new Map<string, { type: string, price: VehiclePrice, n: number }>()
    for (const c of cars) {
      if (c.organizationId !== s.supplierOrganizationId || c.seats !== s.seats || !c.price || VEHICLES[typeOf(settings.types, c.type).kind] !== shape || !carGoes(c, settings.needs, s.date).ok) continue
      const key = JSON.stringify([c.type, c.price])
      groups.set(key, { type: c.type, price: c.price, n: (groups.get(key)?.n ?? 0) + 1 })
    }
    const answers = [...groups.values()].map(g => ({ g, a: ridePrice({ type: g.type, seats: s.seats, price: g.price }, { ...ends, roads: measured.roads, waitHours }, terms, { rules, needs: settings.needs, areas: settings.areas, middle: g.price.mode === 'day' ? areaMiddle(g.price.area) : null }) }))
    const fuel = (g: { type: string, price: VehiclePrice }) => fuelEstimate(g.price, typeOf(settings.types, g.type).kind, measured.roads.trip, settings.rules.dayFuel, rules)
    const able = answers.filter((x): x is { g: typeof x.g, a: Extract<RideAnswer, { ok: true }> } => x.a.ok && x.g.n >= need)
      // Lowest with the fuel a guest would buy counted beside it (Josh, 1 Jan 2027)
      .sort((x, y) => x.a.sum.pesewas + (fuel(x.g) ?? 0) - y.a.sum.pesewas - (fuel(y.g) ?? 0))
    const best = able[0]
    if (!best) {
      const refused = answers.find(x => !x.a.ok)?.a as Extract<RideAnswer, { ok: false }> | undefined
      no(answers.some(x => x.a.ok) || !refused ? 'no_car' : refused.why)
      continue
    }
    const { sum } = best.a
    // What a car's own price says is what its owner is paid, whatever its other products' agreement: our markup and Paystack's fee go on top (D35)
    const guest = guestPricePesewas({ rateBasis: 'net_rate', netRatePesewas: sum.pesewas, publicPricePesewas: null, markupPercent: s.markupPercent }, feeRate(pay))!
    out.set(s.slug, { ok: true, netPesewas: sum.pesewas, guestPesewas: guest, trip: { ...keep, roads: { ...measured.roads, minutes: measured.minutes, by: measured.by }, waitHours, how: sum.how, legs: sum.legs, fuelPesewas: fuel(best.g) } })
  }
  return out
}

/** The least any trip in these cars can cost its owner: what a page says "from". Null when none has a price */
export async function leastForTrip(p: { supplierOrganizationId: string, vehicle: string | null, maxGuests: number | null }): Promise<number | null> {
  const [org] = await getAdminDB().select().from(organization).where(eq(organization.id, p.supplierOrganizationId)).limit(1)
  if (!org) return null
  const [s, cars] = await Promise.all([fleetSettings(org), fleetCars(getAdminDB(), [org.id])])
  const least = cars.filter(c => c.price && c.seats === p.maxGuests && VEHICLES[typeOf(s.types, c.type).kind] === vehicleOf(p.vehicle)).map(({ price }) => price!.mode === 'km' ? price!.leastPesewas : price!.mode === 'meter' ? price!.startPesewas : Math.min(...[price!.insidePesewas, price!.outsidePesewas].filter((x): x is number => x != null)))
  return least.length ? Math.min(...least) : null
}
