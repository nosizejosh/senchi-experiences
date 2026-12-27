/**
 * The vehicles a car transfer can be (#1012, D419), pure and unit-tested
 * (tests/unit/catalogue/vehicles.test.ts). How many each takes is the
 * product's own max guests: a big car may take 5 or 7.
 */
export const VEHICLE_KINDS = ['car', 'big_car', 'minibus', 'bus'] as const
export type VehicleKind = typeof VEHICLE_KINDS[number]
export const VEHICLES: Record<VehicleKind, { name: string, one: string, many: string }> = {
  car: { name: 'Car', one: 'car', many: 'cars' },
  big_car: { name: 'Big car', one: 'big car', many: 'big cars' },
  minibus: { name: 'Minibus', one: 'minibus', many: 'minibuses' },
  bus: { name: 'Bus', one: 'bus', many: 'buses' }
}
/** A product's vehicle: a car unless the host said otherwise */
export const vehicleOf = (v: string | null | undefined) => VEHICLES[VEHICLE_KINDS.find(k => k === v) ?? 'car']
/** What two products of one host share when they are vehicles for the same ride, however it was typed */
export const rideKey = (ride: string) => ride.trim().replace(/\s+/g, ' ').toLowerCase()
