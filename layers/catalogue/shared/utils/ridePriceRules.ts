/**
 * Trips priced from a car's own price (#1121, D267, D531, D532): System →
 * Cars for hire. Whether they are sold at all, how near a place must be to
 * count, and what our fuel estimate is worked out from.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import type { VehicleKind } from './vehicles'

export interface RideRules {
  [k: string]: number | string
  /** yes | no: a ride may be sold by the trip. No until one car can't be sold twice (#1122) */
  sellTrips: string
  /** How near a trip's ends must be to a fixed price's, in a straight line */
  routeKm: number
  /** How far from a city's middle still counts as in it, for a price by the day */
  cityKm: number
  /** The furthest an owner's cars may say they go, by road */
  mostReachKm: number
  /** Fixed prices one owner may keep */
  mostRoutes: number
  /** The longest a car waits for a guest it brings back */
  mostWaitHours: number
  petrolLitrePesewas: number
  dieselLitrePesewas: number
  /** Litres for 100 km, by what it is */
  litresCar: number
  litresBigCar: number
  litresMinibus: number
  litresBus: number
}

export const RIDE_RULES: RuleGroup<RideRules> = {
  key: 'rides',
  title: 'Trips priced by the car',
  intro: 'How a trip from one place to another is priced from each car\'s own price, and the fuel a guest pays for on a day\'s hire.',
  applies: 'It applies to prices worked out from now on. A booking keeps the price it was made with.',
  appliesTo: 'Prices worked out from now on follow them. A booking keeps its own.',
  reviewNote: 'Selling by the trip stays off until one car can\'t be sold to two guests at once (#1122).',
  fields: [
    { key: 'sellTrips', kind: 'choice', label: 'Sell rides by the trip', help: 'Keep it at No until the same car can\'t be sold twice, and until the lawyer and the insurer have answered.', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
    { key: 'routeKm', kind: 'number', label: 'A fixed price counts within', help: 'Of each end of its route, in a straight line.', unit: 'km', min: 1, max: 25 },
    { key: 'cityKm', kind: 'number', label: 'A place is in a city within', help: 'Of its middle, for a car priced by the day in that city. A region is known by its name.', unit: 'km', min: 3, max: 40 },
    { key: 'mostReachKm', kind: 'number', label: 'The furthest an owner\'s cars may go', unit: 'km', min: 50, max: 1500 },
    { key: 'mostRoutes', kind: 'number', label: 'Fixed prices one owner may keep', unit: 'count', min: 1, max: 200 },
    { key: 'mostWaitHours', kind: 'number', label: 'The longest a car waits for a guest', unit: 'hours', min: 1, max: 16 },
    { key: 'petrolLitrePesewas', kind: 'number', label: 'A litre of petrol', help: 'For our fuel estimate. Look at the pump price every two weeks, when it changes.', unit: 'pesewas', min: 100, max: 10_000 },
    { key: 'dieselLitrePesewas', kind: 'number', label: 'A litre of diesel', unit: 'pesewas', min: 100, max: 10_000 },
    { key: 'litresCar', kind: 'number', label: 'A car uses, for 100 km', help: 'Litres of petrol.', unit: 'count', min: 3, max: 30 },
    { key: 'litresBigCar', kind: 'number', label: 'A big car uses, for 100 km', help: 'Litres of petrol.', unit: 'count', min: 4, max: 40 },
    { key: 'litresMinibus', kind: 'number', label: 'A minibus uses, for 100 km', help: 'Litres of diesel.', unit: 'count', min: 5, max: 40 },
    { key: 'litresBus', kind: 'number', label: 'A bus uses, for 100 km', help: 'Litres of diesel.', unit: 'count', min: 8, max: 80 }
  ],
  // The pump prices are GOIL's, read on 1 January 2027 (docs/code/98-ride-prices.md); the litres are our own guess until an owner's are measured
  defaults: { sellTrips: 'no', routeKm: 5, cityKm: 15, mostReachKm: 800, mostRoutes: 40, mostWaitHours: 12, petrolLitrePesewas: 1380, dieselLitrePesewas: 1728, litresCar: 9, litresBigCar: 12, litresMinibus: 12, litresBus: 22 }
}

/** What a sort of vehicle burns: how much for 100 km, and what a litre costs */
export const fuelOf = (kind: VehicleKind, r: RideRules): { litres: number, litrePesewas: number } => ({
  litres: { car: r.litresCar, big_car: r.litresBigCar, minibus: r.litresMinibus, bus: r.litresBus }[kind],
  litrePesewas: kind === 'minibus' || kind === 'bus' ? r.dieselLitrePesewas : r.petrolLitrePesewas
})
