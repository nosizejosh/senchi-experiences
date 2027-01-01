import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { booking, bookingLine, organization, product, rideCar, vehicle } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { fleetList } from '../../../catalogue/server/utils/fleetLists'
import { typeOf } from '../../../catalogue/shared/utils/fleet'
import type { VehicleKind } from '../../../catalogue/shared/utils/vehicles'
import { guestCar, paintOf, tellAt, type GuestCar } from '../../shared/utils/rideCar'

/**
 * Reading which car goes for a ride (#1123, D533). On its own, so the booking
 * layer can read it without loading what chooses, asks and sends. A plate and
 * a driver's number leave here only for the owner, for whoever is on duty, and
 * for the guest inside D205's window.
 */
export type RideCarRow = typeof rideCar.$inferSelect
export interface StandingCar extends RideCarRow {
  make: string, model: string, colour: string, plate: string, type: string, kind: VehicleKind, seats: number, bigBags: number
  /** As it stands now: a question nobody answered in time is closed, and the ride needs a car again */
  state: 'chosen' | 'asked' | 'lapsed'
}

/** The choices that stand for these stops: made for the day the stop is on, not one it was on before it moved */
export async function standingCars(lineIds: string[], now = new Date()): Promise<StandingCar[]> {
  if (!lineIds.length) return []
  const rows = await getAdminDB().select({ r: rideCar, v: { make: vehicle.make, model: vehicle.model, colour: vehicle.colour, plate: vehicle.plate, type: vehicle.type, seats: vehicle.seats, bigBags: vehicle.bigBags } })
    .from(rideCar).innerJoin(vehicle, eq(vehicle.id, rideCar.vehicleId)).innerJoin(bookingLine, eq(bookingLine.id, rideCar.bookingLineId))
    .where(and(inArray(rideCar.bookingLineId, lineIds), isNull(rideCar.endedAt), sql`${rideCar.forDate} = ${bookingLine.onDate}`)).orderBy(rideCar.no)
  if (!rows.length) return []
  const { value: types } = await fleetList('types')
  return rows.map(({ r, v }) => ({ ...r, ...v, kind: typeOf(types, v.type).kind, state: r.status === 'asked' && r.askUntil && r.askUntil <= now ? 'lapsed' : r.status === 'asked' ? 'asked' : 'chosen' }))
}

/** What the guest reads of a ride before its day, and the question they have to answer */
export interface GuestRide {
  product: string, day: number, date: string, time: string, label: string, by: string
  /** What they booked, in a word: "minibus" */
  booked: VehicleKind
  cars: GuestCar[]
  /** When the plate and the number show: ISO */
  opensAt: string
  km: number | null
  /** What one ride costs, all its cars; null while it has no price */
  amountPesewas: number | null
  units: number | null
  ask: { id: string, words: string, colour: string, paint: string, kind: VehicleKind, seats: number, bigBags: number, people: number, backPesewas: number, until: string } | null
}
/** `times`: each stop's own, as the booking's plan has it. Nothing for a ride with no car chosen and no question */
export async function guestRides(b: { id: string, guests: number }, times: (lineId: string) => { date: string, time: string } | undefined, now = new Date()): Promise<GuestRide[]> {
  const db = getAdminDB()
  const lines = await db.select({ id: bookingLine.id, slug: bookingLine.productSlug, day: bookingLine.day, onDate: bookingLine.onDate, startTime: bookingLine.startTime, label: bookingLine.label, guests: bookingLine.guests, units: bookingLine.units, amountPesewas: bookingLine.amountPesewas, trip: bookingLine.trip, arrival: bookingLine.arrival, by: organization.name, kind: product.vehicle })
    .from(bookingLine).innerJoin(booking, eq(booking.id, bookingLine.bookingId)).innerJoin(product, eq(product.id, bookingLine.productId)).leftJoin(organization, eq(organization.id, bookingLine.supplierOrganizationId))
    .where(and(eq(bookingLine.bookingId, b.id), eq(product.kind, 'transfer'), inArray(bookingLine.status, ['held', 'quoted', 'accepted']), inArray(booking.status, ['confirmed', 'balance_due', 'paid'])))
  const cars = await standingCars(lines.map(l => l.id), now)
  return lines.flatMap((l): GuestRide[] => {
    const mine = cars.filter(c => c.bookingLineId === l.id)
    const [chosen, asked] = [mine.filter(c => c.state === 'chosen'), mine.find(c => c.state === 'asked')]
    if (!chosen.length && !asked) return []
    const at = times(l.id) ?? { date: String(l.onDate), time: (l.startTime ?? '').slice(0, 5) }
    return [{
      product: l.slug, day: l.day, date: at.date, time: at.time, label: l.label, by: l.by ?? 'Your host', booked: (l.kind ?? 'car') as VehicleKind,
      cars: chosen.map(c => guestCar(c, at, now)),
      opensAt: new Date(tellAt(at.date, at.time, 0)).toISOString(),
      km: l.trip ? Math.round(l.trip.roads.trip) : null, amountPesewas: l.amountPesewas, units: l.units,
      ask: asked ? { id: asked.id, words: `${asked.colour} ${asked.make} ${asked.model}`, colour: asked.colour, paint: paintOf(asked.colour), kind: asked.kind, seats: asked.seats, bigBags: asked.bigBags, people: l.arrival?.people ?? l.guests ?? b.guests, backPesewas: asked.backPesewas ?? 0, until: asked.askUntil!.toISOString() } : null
    }]
  })
}
