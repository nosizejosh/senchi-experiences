import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm'
import { product, scheduleException, scheduleRule, vehicle, vehiclePaper } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { keepHuntTimes } from '~~/layers/trails/server/utils/huntTicketGuard'
import { trace } from '../../../activity/server/utils/trace'
import { ghanaToday } from '../../../booking/shared/utils/cancel'
import { carGoes, carPapersNeeded, typeOf, type FleetCar } from '../../shared/utils/fleet'
import { FLEET_RULES } from '../../shared/utils/fleetRules'
import { vehicleOf, VEHICLES } from '../../shared/utils/vehicles'
import { fleetList } from './fleetLists'
import { clearPublicCaches } from './publicCache'
import { queueSlotSync } from './slotSync'

/**
 * The cars a product is sold from (#1118, D419, D527). A ride whose places
 * follow its supplier's list has as many places at each time as that owner has
 * cars of its vehicle, taking that many, that can go today. The number is
 * written into the product's own days, so quotes, holds and bookings read it
 * as they always have. With none to send it comes off sale, as a product
 * whose licence ran out does (D167); nothing booked is touched.
 */
type Db = Pick<ReturnType<typeof getAdminDB>, 'select'>

/** An owner's cars with their papers, as the pure rules read them */
export async function fleetCars(db: Db, orgIds: string[]): Promise<(FleetCar & { organizationId: string })[]> {
  if (!orgIds.length) return []
  const cars = await db.select({ id: vehicle.id, organizationId: vehicle.organizationId, type: vehicle.type, seats: vehicle.seats, price: vehicle.price, offRoadSince: vehicle.offRoadSince, clearedAt: vehicle.clearedAt })
    .from(vehicle).where(and(inArray(vehicle.organizationId, orgIds), isNull(vehicle.retiredAt)))
  const papers = await db.select({ vehicleId: vehiclePaper.vehicleId, kind: vehiclePaper.kind, expiresOn: vehiclePaper.expiresOn, checkedAt: vehiclePaper.checkedAt })
    .from(vehiclePaper).where(and(inArray(vehiclePaper.organizationId, orgIds), isNull(vehiclePaper.archivedAt), isNull(vehiclePaper.refusedAt)))
  return cars.map(c => ({
    id: c.id, organizationId: c.organizationId, type: c.type, seats: c.seats, price: c.price, offRoad: !!c.offRoadSince, retired: false, cleared: !!c.clearedAt,
    papers: papers.filter(p => p.vehicleId === c.id).map(p => ({ kind: p.kind, expiresOn: p.expiresOn, checked: !!p.checkedAt }))
  }))
}

/** How many of a supplier's cars could be sent today for a product: the same sort of vehicle, taking as many */
export async function fleetCarsFor(db: Db, p: { supplierOrganizationId: string, vehicle: string | null, maxGuests: number | null }): Promise<number> {
  const [cars, rules, types] = await Promise.all([fleetCars(db, [p.supplierOrganizationId]), rulesNow(FLEET_RULES), fleetList('types')])
  const needed = carPapersNeeded(rules)
  const today = ghanaToday()
  return cars.filter(c => VEHICLES[typeOf(types.value, c.type).kind] === vehicleOf(p.vehicle) && c.seats === p.maxGuests && carGoes(c, needed, today).ok).length
}

export const NO_CARS = 'No car on the owner\'s list can go: one must be on the road, priced, with its papers checked and in date'

/**
 * Writes today's number of cars into every ride sold from an owner's list (or
 * everybody's, at night). Returns what came off sale because nothing can go.
 */
export async function syncFleetProducts(o: { ownerId?: string, productId?: string, userId?: string | null, reason: string }) {
  const db = getAdminDB()
  const rides = await db.select({ id: product.id, name: product.name, status: product.status, supplierOrganizationId: product.supplierOrganizationId, vehicle: product.vehicle, maxGuests: product.maxGuests })
    .from(product).where(and(eq(product.fromFleet, true), o.ownerId ? eq(product.supplierOrganizationId, o.ownerId) : undefined, o.productId ? eq(product.id, o.productId) : undefined))
  const off: { id: string, name: string }[] = []
  let changed = false
  for (const p of rides) {
    const made = await db.transaction(async (tx) => {
      // One at a time for a product, counted again inside: two cars taken off side by side must both be seen
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`fleet:${p.id}`}))`)
      const n = await fleetCarsFor(tx, p)
      if (!n) {
        const gone = p.status === 'published' ? await tx.update(product).set({ status: 'unpublished' }).where(and(eq(product.id, p.id), eq(product.status, 'published'))).returning({ id: product.id }) : []
        return { off: gone.length > 0, days: false }
      }
      // A car ride is never sold as a hunt (one is by the group), so this only holds a slip in our own data back
      await keepHuntTimes(tx, p.id)
      const days = await tx.update(scheduleRule).set({ capacityPerSlot: n }).where(and(eq(scheduleRule.productId, p.id), sql`${scheduleRule.capacityPerSlot} <> ${n}`)).returning({ id: scheduleRule.id })
      // A day somebody gave more places than there are cars
      const capped = await tx.update(scheduleException).set({ capacity: n }).where(and(eq(scheduleException.productId, p.id), gt(scheduleException.capacity, n))).returning({ id: scheduleException.id })
      return { off: false, days: days.length + capped.length > 0 }
    })
    if (made.days) await queueSlotSync(p.id)
    if (made.off) {
      off.push({ id: p.id, name: p.name })
      await trace({ action: 'product.unpublish', userId: o.userId ?? undefined, subject: { type: 'product', id: p.id }, facts: { reason: o.reason } })
    }
    changed ||= made.off || made.days
  }
  if (changed) await clearPublicCaches()
  return off
}
