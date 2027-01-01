import { describe, expect, it } from 'vitest'
import { carPriceProblem, draftOf, paidFor, priceOf, samePrice, tidyPrice, type VehiclePrice } from '../../../layers/catalogue/shared/utils/fleet'
import { fuelEstimate, inArea, leastOfCars, noRideWords, ridePrice, rideTermsChanges, rideTermsProblem, routeCars, sameRideTerms, type RidePlace, type RideRoads, type RideTerms } from '../../../layers/catalogue/shared/utils/ridePrice'
import { RIDE_RULES } from '../../../layers/catalogue/shared/utils/ridePriceRules'

const rules = RIDE_RULES.defaults
const place = (name: string, lat: number, lng: number, region: string): RidePlace => ({ id: name.toLowerCase().replace(/ /g, '-'), name, lat, lng, region })
const TEMA = place('Tema', 5.67, -0.017, 'Greater Accra'), KIA = place('Kotoka airport', 5.6052, -0.1668, 'Greater Accra'), AKO = place('Akosombo', 6.296, 0.051, 'Eastern'), ACCRA = place('Accra', 5.6037, -0.187, 'Greater Accra'), KUMASI = place('Kumasi', 6.6885, -1.6244, 'Ashanti')
const at = (p: RidePlace) => ({ lat: p.lat, lng: p.lng, region: p.region, town: p.name })
const areas = { name: 'Ghana', cities: ['Accra', 'Tema', 'Kumasi'], regions: ['Greater Accra', 'Eastern', 'Ashanti'] }
const km9: VehiclePrice = { mode: 'km', kmPesewas: 900, leastPesewas: 15_000, waitPesewas: 4000 }
const meter: VehiclePrice = { mode: 'meter', startPesewas: 2000, kmPesewas: 1400, waitPesewas: 6000 }
const terms: RideTerms = { base: TEMA, reachKm: 200, comePercent: 0, homePercent: 50, routes: [] }
const fixed: RideTerms = { ...terms, routes: [{ from: KIA, to: AKO, bothWays: true, prices: [{ type: 'car', seats: 4, pesewas: 130_000 }] }] }
/** The kilometres on the boards Josh said yes to */
const ROADS: RideRoads = { out: 23.5, trip: 105.2, home: 91.6 }
const o = { rules, needs: { selfDrive: false }, areas, middle: null }
const go = (price: VehiclePrice, t: RideTerms = terms, x: Partial<Parameters<typeof ridePrice>[1]> = {}, oo: Partial<Parameters<typeof ridePrice>[3]> = {}, type = 'car', seats = 4) =>
  ridePrice({ type, seats, price }, { from: at(KIA), to: at(AKO), roads: ROADS, waitHours: null, ...x }, t, { ...o, ...oo })
const sum = (a: ReturnType<typeof ridePrice>) => { if (!a.ok) throw new Error(a.why); return a.sum }

describe('a trip by distance and on a meter', () => {
  it('is the boards\' own sums', () => {
    expect(sum(go(km9)).pesewas).toBe(135_900)
    expect(sum(go(meter)).pesewas).toBe(213_400)
    expect(sum(go({ mode: 'km', kmPesewas: 1600, leastPesewas: 40_000 })).pesewas).toBe(241_600)
    expect(sum(go(km9, terms, { waitHours: 3 })).pesewas).toBe(211_900)
  })
  it('says each part of the drive, and they add up', () => {
    const s = sum(go(km9, { ...terms, comePercent: 100 }))
    expect(s.legs).toEqual([{ kind: 'come', amount: 23.5, pesewas: 21_150 }, { kind: 'guest', amount: 105.2, pesewas: 94_680 }, { kind: 'home', amount: 91.6, pesewas: 41_220 }])
    expect(Math.abs(s.legs.reduce((n, l) => n + l.pesewas, 0) - s.pesewas)).toBeLessThan(100)
  })
  it('never goes under the least for a trip, and a meter has none', () => {
    const short = { roads: { out: 3, trip: 2.9, home: 4 } }
    expect(sum(go(km9, terms, short))).toMatchObject({ pesewas: 15_000, least: true })
    expect(sum(go({ mode: 'meter', startPesewas: 2000, kmPesewas: 1400 }, { ...terms, homePercent: 0 }, short))).toMatchObject({ pesewas: 6100, least: false })
  })
  it('starts a meter once there and back, and goes home from the pick-up', () => {
    const s = sum(go(meter, terms, { waitHours: 2 }))
    expect(s.legs.map(l => l.kind)).toEqual(['come', 'guest', 'wait', 'return', 'home'])
    expect(s.legs[1]!.pesewas - s.legs[3]!.pesewas).toBe(2000)
    expect(s.legs[4]!.amount).toBe(23.5)
  })
  it('doesn\'t wait without a price for it', () => {
    expect(go({ mode: 'km', kmPesewas: 900, leastPesewas: 100 }, terms, { waitHours: 1 })).toEqual({ ok: false, why: 'no_wait' })
  })
  it('goes as far as its owner says, to either end', () => {
    expect(go(km9, terms, { from: at(KUMASI), roads: { out: 273.9, trip: 247, home: 91.6 } })).toEqual({ ok: false, why: 'too_far', place: 'from', km: 273.9 })
    expect(go(km9, terms, { to: at(KUMASI), roads: { out: 23.5, trip: 261.5, home: 273.9 } })).toMatchObject({ ok: false, place: 'to' })
    expect(go(km9, terms, { roads: { out: 200, trip: 1, home: 200 } }).ok).toBe(true)
  })
  it('is no trip between one place and itself', () => {
    expect(go(km9, terms, { to: at(KIA) })).toEqual({ ok: false, why: 'same_place' })
  })
})

describe('the least a trip can cost', () => {
  const day = (driver: 'always' | 'optional' | 'never') => ({ type: 'suv', seats: 6, price: { mode: 'day', area: 'Accra', insidePesewas: 80_000, outsidePesewas: null, driver, driverPesewas: driver === 'optional' ? 15_000 : null } as unknown as VehiclePrice })
  it('is the lowest of its cars, a cheaper fixed price counted and a driver always in a day', () => {
    const car = { type: 'car', seats: 4, price: km9 }
    expect(leastOfCars([car], [], false)).toBe(15_000)
    expect(leastOfCars([car], [{ from: {} as never, to: {} as never, bothWays: true, prices: [{ type: 'car', seats: 4, pesewas: 9_000 }, { type: 'car', seats: 6, pesewas: 100 }] }], false)).toBe(9_000)
    expect([day('always'), day('optional'), day('never')].map(c => leastOfCars([c], [], false))).toEqual([80_000, 95_000, null])
    expect(leastOfCars([], [], false)).toBeNull()
  })
})

describe('a fixed price', () => {
  it('wins one way, both ways round, and says what the kilometres came to', () => {
    expect(sum(go(km9, fixed))).toMatchObject({ pesewas: 130_000, how: 'route', byKmPesewas: 135_900 })
    expect(sum(go(km9, fixed, { from: at(AKO), to: at(KIA), roads: { out: 91.6, trip: 105.2, home: 23.5 } }))).toMatchObject({ pesewas: 130_000, how: 'route' })
  })
  it('doesn\'t count there and back, another sort of car, or the way it isn\'t for', () => {
    expect(sum(go(km9, fixed, { waitHours: 3 }))).toMatchObject({ how: 'km', pesewas: 211_900 })
    expect(sum(go(km9, fixed, {}, {}, 'car', 5)).how).toBe('km')
    const oneWay = { ...fixed, routes: [{ ...fixed.routes[0]!, bothWays: false }] }
    expect(sum(go(km9, oneWay, { from: at(AKO), to: at(KIA) })).how).toBe('km')
  })
  it('counts near each end and no further, and the nearest wins', () => {
    const osu = { ...at(ACCRA), lat: 5.556, lng: -0.182 }
    expect(sum(go(km9, fixed, { from: at(ACCRA) })).how).toBe('route')
    expect(sum(go(km9, fixed, { from: osu })).how).toBe('km')
    const two = { ...fixed, routes: [...fixed.routes, { from: ACCRA, to: AKO, bothWays: false, prices: [{ type: 'car', seats: 4, pesewas: 120_000 }] }] }
    expect(sum(go(km9, two, { from: at(ACCRA) })).pesewas).toBe(120_000)
    expect(sum(go(km9, two)).pesewas).toBe(130_000)
  })
})

describe('a day\'s hire for a trip', () => {
  const day = (x: Partial<Extract<VehiclePrice, { mode: 'day' }>> = {}): VehiclePrice => ({ mode: 'day', area: 'Greater Accra', insidePesewas: 70_000, outsidePesewas: 95_000, driver: 'always', driverPesewas: null, ...x })
  const inTown = { to: at(TEMA), roads: { out: 23.5, trip: 23.5, home: 0 } }
  it('is the inside price only when both ends are inside', () => {
    expect(sum(go(day(), terms, inTown)).pesewas).toBe(70_000)
    expect(sum(go(day())).pesewas).toBe(95_000)
    expect(sum(go(day(), fixed))).toMatchObject({ how: 'day', pesewas: 95_000, legs: [] })
  })
  it('knows a city by its middle', () => {
    expect(sum(go(day({ area: 'Accra' }), terms, { ...inTown, to: { lat: 5.65, lng: -0.19, region: 'Greater Accra', town: 'Legon' } }, { middle: ACCRA })).pesewas).toBe(70_000)
    expect(sum(go(day({ area: 'Accra' }), terms, inTown, { middle: ACCRA })).pesewas).toBe(95_000)
    expect(inArea({ lat: 0, lng: 0, region: 'Eastern Region', town: null }, 'Eastern', areas, null, 15)).toBe(true)
  })
  it('has no price where that day was left empty', () => {
    expect(go(day({ outsidePesewas: null }))).toEqual({ ok: false, why: 'no_day_price' })
  })
  it('has its driver in it, and a car with none isn\'t offered while guests may not drive', () => {
    expect(sum(go(day({ driver: 'optional', driverPesewas: 20_000 }))).pesewas).toBe(115_000)
    expect(go(day({ driver: 'never' }))).toEqual({ ok: false, why: 'no_driver' })
    expect(go(day({ driver: 'never' }), terms, {}, { needs: { selfDrive: true } }).ok).toBe(true)
  })
  it('has a fuel estimate beside it, there and back, and nothing else has', () => {
    // 2 × 105.2 km at 9 litres for 100 km and GH₵13.80 a litre
    expect(fuelEstimate(day(), 'car', 105.2, 'guest', rules)).toBe(26_100)
    expect(fuelEstimate(day(), 'minibus', 105.2, 'guest', rules)).toBe(43_600)
    expect(fuelEstimate(day(), 'car', 105.2, 'owner', rules)).toBeNull()
    expect(fuelEstimate(km9, 'car', 105.2, 'guest', rules)).toBeNull()
  })
})

describe('what an owner may save', () => {
  it('asks for a base, a reach inside the limit, and prices that are prices', () => {
    expect(rideTermsProblem(fixed, rules)).toBeNull()
    expect(rideTermsProblem({ ...terms, base: undefined as unknown as RidePlace }, rules)).toMatch(/start from/)
    for (const reachKm of [0, 801, 12.5]) expect(rideTermsProblem({ ...terms, reachKm }, rules)).toMatch(/800 km/)
    expect(rideTermsProblem({ ...terms, comePercent: 30 as 50 }, rules)).toMatch(/empty/)
    const r = fixed.routes[0]!
    expect(rideTermsProblem({ ...terms, routes: [{ ...r, prices: [] }] }, rules)).toMatch(/Give a price/)
    expect(rideTermsProblem({ ...terms, routes: [{ ...r, prices: [{ type: 'car', seats: 4, pesewas: 0 }] }] }, rules)).toMatch(/more than nothing/)
    expect(rideTermsProblem({ ...terms, routes: [{ ...r, to: KIA }] }, rules)).toMatch(/different places/)
    expect(rideTermsProblem({ ...terms, routes: [r, { ...r, from: AKO, to: KIA, bothWays: false }] }, rules)).toMatch(/twice/)
    expect(rideTermsProblem({ ...terms, routes: Array.from({ length: 41 }, () => r) }, rules)).toMatch(/at most 40/)
  })
  it('says what changed, and the same said again is no change', () => {
    expect(rideTermsChanges(terms, { ...fixed, reachKm: 150 }, () => 'Car')).toEqual(['Goes up to: 200 km becomes 150 km', 'Kotoka airport to Akosombo: Car, 4 seats GH₵1,300, both ways'])
    expect(rideTermsChanges(fixed, terms, () => 'Car')).toEqual(['Kotoka airport to Akosombo: no fixed price any more'])
    expect(rideTermsChanges(null, terms, () => 'Car')).toEqual(['Starts from: Tema', 'Goes up to: 200 km', 'Empty on the way to the guest: nothing', 'Empty on the way home: half'])
    expect(sameRideTerms(fixed, structuredClone(fixed))).toBe(true)
    expect(sameRideTerms(null, terms)).toBe(false)
  })
  it('prices a route for each sort of car by distance or on a meter', () => {
    expect(routeCars([{ type: 'minibus', seats: 14, price: meter }, { type: 'car', seats: 4, price: km9 }, { type: 'car', seats: 4, price: meter }, { type: 'bus', seats: 29, price: { mode: 'day', area: 'Accra', insidePesewas: 1, outsidePesewas: null, driver: 'always', driverPesewas: null } }, { type: 'car', seats: 6, price: null }]))
      .toEqual([{ type: 'car', seats: 4 }, { type: 'minibus', seats: 14 }])
  })
  it('tells the owner why a trip isn\'t offered', () => {
    const a = go(km9, terms, { to: at(KUMASI), roads: { out: 23.5, trip: 261.5, home: 273.9 } })
    expect(a.ok ? '' : noRideWords(a, { from: 'Kotoka airport', to: 'Kumasi', base: 'Tema', reachKm: 200 })).toBe('Guests won\'t be offered this. Kumasi is 274 km from Tema, and your cars go up to 200 km.')
  })
})

describe('an hour of waiting on a car\'s own price (D528, D531)', () => {
  it('is kept, may be left empty, and a price from before it is the same price', () => {
    expect(carPriceProblem(km9, areas)).toBeNull()
    expect(carPriceProblem({ ...km9, waitPesewas: 0 }, areas)).toMatch(/hour of waiting/)
    expect(samePrice({ mode: 'km', kmPesewas: 900, leastPesewas: 15_000 }, { ...km9, waitPesewas: null })).toBe(true)
    expect(samePrice({ mode: 'km', kmPesewas: 900, leastPesewas: 15_000 }, km9)).toBe(false)
    expect(samePrice(priceOf(draftOf(km9, 'Accra')), km9)).toBe(true)
    expect(tidyPrice({ ...km9, waitPesewas: null })).toEqual({ mode: 'km', kmPesewas: 900, leastPesewas: 15_000 })
    expect(carPriceProblem({ mode: 'day', area: 'Accra', insidePesewas: 1, outsidePesewas: null, driver: 'always', driverPesewas: null, waitPesewas: 1 } as unknown as VehiclePrice, areas)).toMatch(/one way/)
  })
  it('shows what a wait and the drive back pay', () => {
    expect(paidFor(km9).at(-1)).toEqual({ words: '60 km, 3 hours\' wait, and back', pesewas: 120_000 })
    expect(paidFor({ mode: 'meter', startPesewas: 2000, kmPesewas: 1400 })).toHaveLength(2)
  })
})
