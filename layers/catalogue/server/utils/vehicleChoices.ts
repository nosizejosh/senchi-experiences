import { and, asc, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import { product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { childSeatsProblem } from '../../shared/utils/pickup'
import { rideKey, vehicleOf } from '../../shared/utils/vehicles'
import { planDay, type PlannedDay, type PlanRequest } from './planQuote'

/** One vehicle a guest can take for a stop, as they read it (#1083, D419) */
export interface VehicleChoice {
  product: string
  name: string
  /** "Big car, takes 6", "2 cars, take 4 each" */
  words: string
  amountPesewas: number | null
  /** Why it can't be taken; null when it can */
  why: string | null
  /** The lowest price among those that can, with any fuel the guest buys counted in */
  lowest?: true
  /** On a day's hire for a trip (#1121, D532): our estimate of the fuel the guest buys for all its cars. In no total */
  fuelEstimatePesewas?: number
}

/**
 * For each stop that is one vehicle of a ride, every vehicle the same host
 * sells for it: for the same people, flights and day, priced by the quote
 * engine as if it were on the plan. Empty for a ride with one vehicle, so a
 * plan without one costs nothing more.
 */
export async function vehicleChoices(input: PlanRequest, plan: PlannedDay, address?: string): Promise<Record<string, VehicleChoice[]>> {
  const riding = [...plan.products.values()].filter(p => p.ride && plan.stops.some(s => s.product === p.slug))
  if (!riding.length) return {}
  const rows = await getAdminDB().select({ slug: product.slug, name: product.name, organizationId: product.organizationId, ride: product.ride, vehicle: product.vehicle, seats: product.maxGuests, childSeats: product.childSeats, pickup: product.airportPickup, dropoff: product.airportDropoff, tripPriced: product.tripPriced })
    .from(product).where(and(inArray(product.organizationId, riding.map(p => p.organizationId)), eq(product.status, 'published'), ne(product.inStay, 'only'), eq(product.priceBasis, 'car'), isNotNull(product.ride), isNotNull(product.maxGuests), isNotNull(product.guestPricePesewas)))
    .orderBy(asc(product.maxGuests), asc(product.createdAt))
  type Stop = Exclude<NonNullable<PlanRequest['stops']>[number], string>
  const asked = new Map<string, Stop>((input.stops ?? []).map(x => typeof x === 'string' ? [x, { product: x }] : [x.product, x]))
  const out: Record<string, VehicleChoice[]> = {}
  for (const p of riding) {
    // An airport pick-up is no choice for a ride into town, whatever the host called them; nor is one price for any trip beside one for this trip
    const same = rows.filter((r, i) => r.organizationId === p.organizationId && rideKey(r.ride!) === rideKey(p.ride!) && r.pickup === p.airportPickup && r.dropoff === p.airportDropoff && r.tripPriced === p.tripPriced && rows.findIndex(x => x.slug === r.slug) === i).slice(0, 10)
    if (same.length < 2) continue
    const { product: _slug, ...stop } = asked.get(p.slug) ?? { product: p.slug }
    const arrivals = stop.arrivals
    const seatsWhy = new Map(same.map(r => [r.slug, arrivals?.some(a => childSeatsProblem(a.childSeats, r.childSeats)) ? 'Not enough children\'s seats' : null]))
    const able = same.filter(r => !seatsWhy.get(r.slug))
    // On the day's other stops, since the drive to the airport starts at the last of them; a stay's shares would have to add up, so none
    const rest = p.airportDropoff ? [...asked.values()].filter(x => x.product !== p.slug && !same.some(r => r.slug === x.product) && plan.products.get(x.product)?.priceBasis !== 'night') : []
    const fuel = new Map<string, number>()
    const price = (these: typeof able) => planDay({ theme: input.theme, date: input.date, guests: input.guests, nights: input.nights, company: input.company, stops: [...rest, ...these.map(r => ({ ...stop, product: r.slug }))] }, {}, { address }).then((x) => { for (const [slug, t] of x.trips) if (t.fuelPesewas) fuel.set(slug, t.fuelPesewas); return x.quote.lines })
    // One that can't make the flight, since its host wants longer at the airport, refuses the day: then each is priced alone, and that one says so
    const refused = new Set<string>()
    const priced = !able.length ? [] : await price(able).catch(async () => (await Promise.all(able.map(r => price([r]).catch(() => { refused.add(r.slug); return [] })))).flat())
    const choices = same.map((r): VehicleChoice => {
      const lines = priced.filter(l => l.product === r.slug)
      const units = lines.reduce((n, l) => n + (l.units ?? 0), 0)
      const amount = lines.length && lines.every(l => l.amountPesewas != null) ? lines.reduce((n, l) => n + l.amountPesewas!, 0) : null
      const v = vehicleOf(r.vehicle)
      const shut = lines.find(l => ['closed', 'full', 'too_short'].includes(l.availability))
      return {
        product: r.slug,
        name: r.name,
        words: units > 1 ? `${units} ${v.many}, take ${r.seats} each` : `${v.name}, takes ${r.seats}`,
        amountPesewas: amount,
        ...(units && fuel.has(r.slug) ? { fuelEstimatePesewas: units * fuel.get(r.slug)! } : {}),
        why: seatsWhy.get(r.slug) ?? (refused.has(r.slug) ? 'Can\'t make that flight' : shut && p.tripPriced && shut.note ? shut.note : shut ? shut.availability === 'full' || shut.soldOut ? 'Not enough free that day' : 'Not running that day' : amount == null ? 'Price to confirm' : null)
      }
    })
    // Two of a kind and size are told apart by name
    for (const c of choices) if (choices.some(x => x !== c && x.words === c.words)) c.words = `${c.name}: ${c.words.charAt(0).toLowerCase()}${c.words.slice(1)}`
    const withFuel = (c: VehicleChoice) => (c.amountPesewas ?? Infinity) + (c.fuelEstimatePesewas ?? 0)
    const lowest = choices.filter(c => !c.why).sort((a, b) => withFuel(a) - withFuel(b))[0]
    if (lowest) lowest.lowest = true
    // Cars priced by the trip are listed by the two together (Josh, 1 Jan 2027, D532), those that can't be taken last
    if (p.tripPriced) choices.sort((a, b) => Number(!!a.why) - Number(!!b.why) || (withFuel(a) < withFuel(b) ? -1 : withFuel(a) > withFuel(b) ? 1 : 0))
    out[p.slug] = choices
  }
  return out
}
