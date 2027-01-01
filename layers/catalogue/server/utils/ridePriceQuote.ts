import { and, eq, gte, inArray, notInArray } from 'drizzle-orm'
import { booking, bookingLine, organization, product, rideTerms } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ghanaToday } from '../../../booking/shared/utils/cancel'
import { feeRate, PAYSTACK_RULES } from '../../../booking/shared/utils/termsFeesRules'
import { carGoes, priceKey, typeOf, type VehiclePrice } from '../../shared/utils/fleet'
import { guestPricePesewas } from '../../shared/utils/pricing'
import { fuelEstimate, leastOfCars, ridePrice, type BookedTrip, type NoRide, type RideAnswer } from '../../shared/utils/ridePrice'
import { RIDE_RULES } from '../../shared/utils/ridePriceRules'
import { rideKey, VEHICLE_KINDS, VEHICLES, vehicleOf } from '../../shared/utils/vehicles'
import { fleetCars } from './fleetSale'
import { fleetSettings } from './fleetStore'
import { placesNow } from './placeService'
import { areaMiddle, rideRoads, tripPlace } from './ridePriceRoads'

/**
 * The price of a trip for a product sold from its owner's cars (#1121, D531),
 * for the quote engine: the same sum shows the price and charges it. The
 * request says only which places and how long to wait; the cars, their prices
 * and the road are read here.
 */
export interface TripAsk { from: string, to: string, waitHours?: number }
/** A ride already booked: its trip, what a car of it cost the guest, and what its owner is paid for one */
export interface KeptRide { trip: BookedTrip, guestPesewas: number | null, netPesewas: number | null }
export interface RideStop { slug: string, supplierOrganizationId: string, vehicle: string | null, seats: number, markupPercent: number, guests: number, date: string, ask: TripAsk | null, /** A booking's own, being moved */ kept: KeptRide | null }
export type PricedRide = { ok: true, /** What the owner is paid a car */ netPesewas: number | null, guestPesewas: number | null, /** As it was booked, never priced again */ kept?: true, trip: BookedTrip } | { ok: false, note: string }

const WHY: Record<NoRide | 'off' | 'no_trip' | 'no_terms' | 'no_car', string> = {
  off: 'Not open for booking yet',
  no_trip: 'Say where from and where to',
  no_terms: 'This owner hasn\'t said what a trip costs yet',
  no_car: 'Not enough cars for everyone that day',
  too_far: 'Further than these cars go',
  same_place: 'Choose two different places',
  no_wait: 'This car doesn\'t wait',
  no_day_price: 'This car doesn\'t go there',
  no_driver: 'Not hired for a trip yet'
}

/**
 * `address`: whose page asks, so one address can't use up everyone's look-ups
 * (R39). A company hears only of a place its own list gave this guest, under
 * its name, or of a town on ours, which says nothing of anybody.
 */
export async function priceRides(stops: RideStop[], address?: string): Promise<Map<string, PricedRide>> {
  const out = new Map<string, PricedRide>()
  if (!stops.length) return out
  const db = getAdminDB()
  const owners = [...new Set(stops.map(s => s.supplierOrganizationId))]
  const [rules, pay, cars, rows] = await Promise.all([
    rulesNow(RIDE_RULES), rulesNow(PAYSTACK_RULES), fleetCars(db, owners),
    db.select({ org: organization, terms: rideTerms.terms }).from(organization).leftJoin(rideTerms, eq(rideTerms.organizationId, organization.id)).where(inArray(organization.id, owners))
  ])
  const asker = address ? { told: (await placesNow()).company, address } : undefined
  const found = new Map<string, Awaited<ReturnType<typeof tripPlace>>>()
  const placeOf = async (id: string) => {
    if (!found.has(id)) found.set(id, await tripPlace(id, asker))
    const p = found.get(id)
    if (!p) throw createError({ statusCode: 400, statusMessage: 'I can\'t find one of those places now. Choose it again.' })
    return p
  }
  for (const s of stops) {
    const no = (why: keyof typeof WHY) => out.set(s.slug, { ok: false, note: WHY[why] })
    const owner = rows.find(r => r.org.id === s.supplierOrganizationId)
    const terms = owner?.terms
    // Off, no new one is sold, and the day's other stops go on without it; a booking already made can still be moved
    if (rules.sellTrips !== 'yes' && !s.kept) { no('off'); continue }
    if (!s.ask && !s.kept) { no('no_trip'); continue }
    if (!owner || (!terms && !s.kept)) { no('no_terms'); continue }
    if (s.ask?.waitHours && s.ask.waitHours > rules.mostWaitHours) throw createError({ statusCode: 400, statusMessage: `A car waits ${rules.mostWaitHours} hours at most.` })
    const settings = await fleetSettings(owner.org)
    const need = Math.ceil(s.guests / s.seats)
    const shape = vehicleOf(s.vehicle)
    const going = cars.filter(c => c.organizationId === s.supplierOrganizationId && c.seats === s.seats && VEHICLES[typeOf(settings.types, c.type).kind] === shape && carGoes(c, settings.needs, s.date).ok)
    // Moved to another day: the same trip at the price it was booked at, for the guest and its owner, while there are cars for it (D531)
    if (s.kept) {
      if (going.length < need) no('no_car')
      else out.set(s.slug, { ok: true, kept: true, netPesewas: s.kept.netPesewas, guestPesewas: s.kept.guestPesewas, trip: s.kept.trip })
      continue
    }

    const [from, to] = [await placeOf(s.ask!.from), await placeOf(s.ask!.to)]
    const measured = await rideRoads(terms!.base, from.place, to.place, asker)
    const ends = { from: from.place, to: to.place }
    const keep = { from: from.keep, to: to.keep }
    const waitHours = s.ask!.waitHours ?? null

    // Cars a guest would see as the same thing are one price (D527). The lowest that has enough for everyone
    const groups = new Map<string, { type: string, price: VehiclePrice, n: number }>()
    for (const c of going) {
      if (!c.price) continue
      const key = `${c.type} ${priceKey(c.price)}`
      groups.set(key, { type: c.type, price: c.price, n: (groups.get(key)?.n ?? 0) + 1 })
    }
    const answers = [...groups.values()].map(g => ({ g, a: ridePrice({ type: g.type, seats: s.seats, price: g.price }, { ...ends, roads: measured.roads, waitHours }, terms!, { rules, needs: settings.needs, areas: settings.areas, middle: g.price.mode === 'day' ? areaMiddle(g.price.area) : null }) }))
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

/** The least a trip in these cars can cost its owner: what a page says "from", and never what a booking is charged. Cars that can go today, or all of them when none can. Null when none has a price */
export async function leastForTrip(p: { supplierOrganizationId: string, vehicle: string | null, maxGuests: number | null }): Promise<number | null> {
  const db = getAdminDB()
  const [row] = await db.select({ org: organization, terms: rideTerms.terms }).from(organization).leftJoin(rideTerms, eq(rideTerms.organizationId, organization.id)).where(eq(organization.id, p.supplierOrganizationId)).limit(1)
  if (!row) return null
  const [s, all] = await Promise.all([fleetSettings(row.org), fleetCars(db, [row.org.id])])
  const cars = all.filter(c => c.price && c.seats === p.maxGuests && VEHICLES[typeOf(s.types, c.type).kind] === vehicleOf(p.vehicle))
  const going = cars.filter(c => carGoes(c, s.needs, ghanaToday()).ok)
  return leastOfCars((going.length ? going : cars).map(c => ({ type: c.type, seats: c.seats, price: c.price! })), row.terms?.routes ?? [], s.needs.selfDrive)
}

/** Somebody has booked this product for a day to come, by the trip or not: how it is priced stays (D531) */
export async function bookedAhead(productId: string): Promise<boolean> {
  const [row] = await getAdminDB().select({ id: bookingLine.id }).from(bookingLine).innerJoin(booking, eq(booking.id, bookingLine.bookingId))
    .where(and(eq(bookingLine.productId, productId), gte(bookingLine.onDate, ghanaToday()), notInArray(bookingLine.status, ['cancelled', 'declined']), notInArray(booking.status, ['cancelled', 'refunded', 'expired']))).limit(1)
  return !!row
}

/**
 * What a ride already booked would cost in one other car, for its owner and
 * for the guest (#1123, D534). A trip is worked out again from that car's own
 * price by the road the booking keeps; a ride with one price, from the product
 * the same host sells for a car like it. Null when neither says.
 */
export async function priceInCar(p: { product: Pick<typeof product.$inferSelect, 'id' | 'organizationId' | 'supplierOrganizationId' | 'ride' | 'markupPercent' | 'priceBasis'>, trip: BookedTrip | null, car: { type: string, seats: number, price: VehiclePrice | null } }): Promise<{ netPesewas: number | null, guestPesewas: number } | null> {
  const db = getAdminDB()
  const [row] = await db.select({ org: organization, terms: rideTerms.terms }).from(organization).leftJoin(rideTerms, eq(rideTerms.organizationId, organization.id)).where(eq(organization.id, p.product.supplierOrganizationId)).limit(1)
  if (!row) return null
  const settings = await fleetSettings(row.org)
  if (p.trip) {
    if (!p.car.price || !row.terms) return null
    const [rules, pay] = await Promise.all([rulesNow(RIDE_RULES), rulesNow(PAYSTACK_RULES)])
    // A company's point isn't kept: its town is, and the road was measured then. A place without a point is never near a fixed price's end
    const end = (x: BookedTrip['from']) => ({ lat: x.lat ?? Number.NaN, lng: x.lng ?? Number.NaN, region: x.region, town: x.town })
    const a = ridePrice({ type: p.car.type, seats: p.car.seats, price: p.car.price }, { from: end(p.trip.from), to: end(p.trip.to), roads: p.trip.roads, waitHours: p.trip.waitHours }, row.terms, { rules, needs: settings.needs, areas: settings.areas, middle: p.car.price.mode === 'day' ? areaMiddle(p.car.price.area) : null })
    if (!a.ok) return null
    return { netPesewas: a.sum.pesewas, guestPesewas: guestPricePesewas({ rateBasis: 'net_rate', netRatePesewas: a.sum.pesewas, publicPricePesewas: null, markupPercent: p.product.markupPercent }, feeRate(pay))! }
  }
  if (!p.product.ride) return null
  const kind = typeOf(settings.types, p.car.type).kind
  const others = await db.select({ ride: product.ride, vehicle: product.vehicle, seats: product.maxGuests, net: product.netRatePesewas, guest: product.guestPricePesewas }).from(product)
    .where(and(eq(product.organizationId, p.product.organizationId), eq(product.supplierOrganizationId, p.product.supplierOrganizationId), eq(product.status, 'published'), eq(product.priceBasis, 'car'), eq(product.tripPriced, false)))
  const like = others.find(o => o.ride && rideKey(o.ride) === rideKey(p.product.ride!) && VEHICLE_KINDS.find(k => k === o.vehicle) === kind && o.seats === p.car.seats && o.guest != null)
  return like ? { netPesewas: like.net, guestPesewas: like.guest! } : null
}
