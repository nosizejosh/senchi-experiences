import { describe, expect, it } from 'vitest'
import { AREAS_START, areasProblem, carGoes, cleanPlate, clearedWords, DEFAULT_VEHICLE_TYPES, draftOf, fleetChoices, fuelWords, needsYes, paidFor, plateKey, priceOf, carPriceProblem, carPriceWords, typedPesewas, typesProblem, vehicleProblems, type FleetCar, type VehiclePrice, type CarNeeds } from '../../../layers/catalogue/shared/utils/fleet'
import { FLEET_RULES } from '../../../layers/catalogue/shared/utils/fleetRules'

const limits = FLEET_RULES.defaults
const areas = AREAS_START.GH!
const day: VehiclePrice = { mode: 'day', area: 'Greater Accra', insidePesewas: 70_000, outsidePesewas: 95_000, driver: 'optional', driverPesewas: 20_000 }
const km: VehiclePrice = { mode: 'km', kmPesewas: 900, leastPesewas: 15_000 }
const meter: VehiclePrice = { mode: 'meter', startPesewas: 2_000, kmPesewas: 1_400 }
const papers = (until: string) => [{ kind: 'insurance', expiresOn: until, checked: true }, { kind: 'roadworthy', expiresOn: until, checked: true }]
const car = (o: Partial<FleetCar> = {}): FleetCar => ({ id: crypto.randomUUID(), type: 'minibus', seats: 14, price: { ...day, driver: 'always', driverPesewas: null }, offRoad: false, retired: false, cleared: true, papers: papers('2027-06-30'), ...o })
const today = '2027-01-01'
const need: CarNeeds = { papers: ['insurance', 'roadworthy'], selfDrive: false }

describe('a number plate (#1118, D527)', () => {
  it('is the same plate however it was typed, old format or new', () => {
    expect(plateKey('gt 5512-20')).toBe(plateKey('GT-5512 20'))
    expect(cleanPlate('  gr  3350 - ad ')).toBe('GR 3350-AD')
    expect(plateKey('GT 5512-20')).not.toBe(plateKey('GT 5513-20'))
  })
  it('says no to what isn\'t one', () => {
    for (const p of ['', 'GT', 'ABCDEFG', 'x'.repeat(30), '<b>GT 1</b>']) expect(cleanPlate(p), p).toBeNull()
  })
})

describe('one way of pricing a car (#1118, D528)', () => {
  it('takes each way with its own numbers', () => {
    for (const p of [day, km, meter]) expect(carPriceProblem(p, areas), p.mode).toBeNull()
  })
  it('never two ways at once', () => {
    expect(carPriceProblem({ ...day, kmPesewas: 900 } as never, areas)).toMatch(/one way/i)
    expect(carPriceProblem({ ...km, insidePesewas: 70_000 } as never, areas)).toMatch(/one way/i)
  })
  it('asks for an area on the country\'s list, and a price somewhere', () => {
    expect(carPriceProblem({ ...day, area: 'Lagos' }, areas)).toMatch(/area/i)
    expect(carPriceProblem({ ...day, insidePesewas: null, outsidePesewas: null }, areas)).toMatch(/price/i)
    expect(carPriceProblem({ ...day, outsidePesewas: null }, areas)).toBeNull()
  })
  it('asks what a driver adds only when a driver is optional', () => {
    expect(carPriceProblem({ ...day, driverPesewas: null }, areas)).toMatch(/driver/i)
    expect(carPriceProblem({ ...day, driver: 'never' }, areas)).toMatch(/driver/i)
    expect(carPriceProblem({ ...day, driver: 'never', driverPesewas: null }, areas)).toBeNull()
  })
  it('refuses nothing, part pesewas and below zero', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, 1e12]) expect(carPriceProblem({ ...km, kmPesewas: bad }, areas), String(bad)).toBeTruthy()
  })
  it('works out what the owner is paid', () => {
    expect(paidFor(day)).toEqual([
      { words: 'A day in Greater Accra, no driver', pesewas: 70_000 }, { words: 'The same, with a driver', pesewas: 90_000 }, { words: 'A day outside it, no driver', pesewas: 95_000 }
    ])
    expect(paidFor(km)).toEqual([{ words: 'A 60 km trip', pesewas: 54_000 }, { words: 'A 10 km trip', pesewas: 15_000 }])
    expect(paidFor(meter)).toEqual([{ words: 'A 60 km trip', pesewas: 86_000 }, { words: 'A 10 km trip', pesewas: 16_000 }])
  })
  it('fuel on a day\'s hire is the guest\'s, unless the setting says otherwise; on a trip it is in the price', () => {
    expect(fuelWords(day, limits)).toBe('The guest pays for fuel.')
    expect(fuelWords(day, { dayFuel: 'owner' })).toBe('Fuel is in the price.')
    expect(fuelWords(km, limits)).toBe('Fuel is in the price.')
  })
  it('says a price in a line', () => {
    expect(carPriceWords(day)).toBe('GH₵700 a day in Greater Accra, GH₵950 outside it. A driver adds GH₵200')
    expect(carPriceWords(km)).toBe('GH₵9 a kilometre, GH₵150 at least')
    expect(carPriceWords(meter)).toBe('On a meter: starts at GH₵20, then GH₵14 a kilometre')
    expect(carPriceWords(null)).toBe('No price yet')
  })
})

describe('which cars can go (#1118, D166, D527)', () => {
  it('one with its papers checked and in date, on the last day too', () => {
    expect(carGoes(car(), need, today)).toEqual({ ok: true })
    expect(carGoes(car({ papers: papers(today) }), need, today).ok).toBe(true)
  })
  it('never with a paper out of date, missing or not checked', () => {
    expect(carGoes(car({ papers: papers('2026-12-31') }), need, today)).toMatchObject({ ok: false, why: 'paper_out', kind: 'insurance' })
    expect(carGoes(car({ papers: papers('2027-06-30').slice(0, 1) }), need, today)).toMatchObject({ ok: false, why: 'paper_missing', kind: 'roadworthy' })
    expect(carGoes(car({ papers: papers('2027-06-30').map(p => ({ ...p, checked: false })) }), need, today)).toMatchObject({ ok: false, why: 'paper_unchecked' })
  })
  it('a renewal counts once it is checked, and an old one stands until then', () => {
    const renewed = [...papers('2027-01-31'), { kind: 'insurance', expiresOn: '2028-01-31', checked: false }]
    expect(carGoes(car({ papers: renewed }), need, '2027-01-31').ok).toBe(true)
    expect(carGoes(car({ papers: renewed }), need, '2027-02-01')).toMatchObject({ ok: false, why: 'paper_unchecked' })
  })
  it('never one off the road, sold, without a price or not looked at yet', () => {
    expect(carGoes(car({ offRoad: true }), need, today)).toMatchObject({ why: 'off_road' })
    expect(carGoes(car({ retired: true }), need, today)).toMatchObject({ why: 'retired' })
    expect(carGoes(car({ price: null }), need, today)).toMatchObject({ why: 'no_price' })
    expect(carGoes(car({ cleared: false }), need, today)).toMatchObject({ why: 'not_cleared' })
  })
})

describe('what guests can choose (#1118, D419)', () => {
  it('3 minibuses for 14 at one price are one choice with 3; one off the road takes one away', () => {
    const three = [car(), car(), car()]
    expect(fleetChoices(three, need, today).map(c => [c.cars.length, c.free])).toEqual([[3, 3]])
    expect(fleetChoices([three[0]!, three[1]!, car({ offRoad: true })], need, today).map(c => [c.cars.length, c.free])).toEqual([[3, 2]])
  })
  it('other seats, another type or another price is another choice', () => {
    expect(fleetChoices([car(), car({ seats: 11 }), car({ type: 'bus' }), car({ price: km })], need, today)).toHaveLength(4)
  })
  it('a price typed in another order is the same price', () => {
    const p = car().price as Extract<VehiclePrice, { mode: 'day' }>
    expect(fleetChoices([car(), car({ price: { outsidePesewas: p.outsidePesewas, driver: p.driver, mode: 'day', insidePesewas: p.insidePesewas, area: p.area, driverPesewas: null } })], need, today)).toHaveLength(1)
  })
  it('one hired only without a driver waits for the insurer, whatever its papers say (D528)', () => {
    const alone = car({ price: { ...day, driver: 'never', driverPesewas: null } as VehiclePrice })
    expect(carGoes(alone, need, today)).toMatchObject({ ok: false, why: 'self_drive' })
    expect(carGoes(alone, { ...need, selfDrive: true }, today)).toEqual({ ok: true })
    expect(carGoes(car({ price: { ...day, driver: 'optional', driverPesewas: 20_000 } as VehiclePrice }), need, today)).toEqual({ ok: true })
  })
  it('leaves out one the owner no longer has', () => expect(fleetChoices([car({ retired: true })], need, today)).toEqual([]))
})

describe('what waits for a yes (D292, D326)', () => {
  const now = { type: 'minibus', seats: 14, price: km }
  it('type, seats and price; nothing else', () => {
    expect(needsYes(now, { type: 'minibus', seats: 14, price: { ...km } })).toEqual([])
    expect(needsYes(now, { type: 'bus', seats: 29, price: { ...km, kmPesewas: 1_000 } })).toEqual(['type', 'seats', 'price'])
  })
  it('says each in words', () => expect(clearedWords('seats', 14, 11, DEFAULT_VEHICLE_TYPES)).toBe('Seats: 14 becomes 11'))
})

describe('what an owner types (#1118)', () => {
  const ok = { type: 'car', seats: 4, make: 'Toyota', model: 'Corolla', year: 2018, colour: 'Silver', plate: 'GR 4821-22', airCon: true, bigBags: 2, childSeats: 1, price: day }
  const problems = (o: object) => vehicleProblems({ ...ok, ...o } as never, { types: DEFAULT_VEHICLE_TYPES, areas, limits, thisYear: 2027 }).map(p => p.field)
  it('is fine whole, and names each thing that is wrong', () => {
    expect(problems({})).toEqual([])
    expect(problems({ type: 'boat', seats: 0, make: '', year: 2109, plate: 'none', childSeats: 9 })).toEqual(['type', 'seats', 'make', 'year', 'plate', 'childSeats'])
  })
  it('takes next year\'s model and no later', () => {
    expect(problems({ year: 2028 })).toEqual([])
    expect(problems({ year: 2029 })).toEqual(['year'])
  })
  it('a car with no price yet can be kept', () => expect(problems({ price: null })).toEqual([]))
  it('takes no link or markup in a name', () => expect(problems({ model: 'see www.cars.com' })).toEqual(['model']))
})

describe('the lists 82Brands keeps (D267, D528)', () => {
  it('Ghana starts with its 6 metropolitan cities and 16 regions', () => {
    expect([areas.cities.length, areas.regions.length]).toEqual([6, 16])
    expect(areasProblem(AREAS_START)).toBeNull()
  })
  it('no place twice, none empty, every country by its two letters', () => {
    expect(areasProblem({ GH: { ...areas, cities: ['Accra', 'accra '] } })).toMatch(/twice/)
    expect(areasProblem({ GH: { ...areas, regions: [''] } })).toBeTruthy()
    expect(areasProblem({ Ghana: areas })).toBeTruthy()
    expect(areasProblem({})).toBeTruthy()
  })
  it('types keep their key, and every one is drawn as one of four', () => {
    expect(typesProblem(DEFAULT_VEHICLE_TYPES)).toBeNull()
    expect(typesProblem([...DEFAULT_VEHICLE_TYPES, { key: 'van', name: 'Van', one: 'van', many: 'vans', kind: 'minibus' }])).toBeNull()
    expect(typesProblem([...DEFAULT_VEHICLE_TYPES, DEFAULT_VEHICLE_TYPES[0]!])).toMatch(/twice/)
    expect(typesProblem([{ key: 'van', name: 'Van', one: 'van', many: 'vans', kind: 'boat' as never }])).toBeTruthy()
  })
})

describe('the price form (D528)', () => {
  it('opens as it was saved, each way', () => {
    for (const p of [day, km, meter, { ...day, outsidePesewas: null, driver: 'never', driverPesewas: null } as VehiclePrice]) expect(priceOf(draftOf(p, 'Accra'))).toEqual(p)
  })
  it('choosing another way leaves the first one\'s numbers out', () => {
    const d = { ...draftOf(day, 'Accra'), mode: 'km' as const, km: '9', least: '150' }
    expect(priceOf(d)).toEqual(km)
  })
  it('a kilometre by distance and one on a meter are two boxes', () => {
    expect(draftOf(km, 'Accra')).toMatchObject({ km: '9', meterKm: '' })
    expect(draftOf(meter, 'Accra').km).toBe('')
  })
  it('a driver who isn\'t optional adds nothing, whatever was typed before', () => {
    expect(priceOf({ ...draftOf(day, 'Accra'), driver: 'always' })).toMatchObject({ driverPesewas: null })
  })
  it('reads an amount as people write it', () => {
    expect(['2,200', 'GH₵ 9.50', '0.5', '', '  '].map(typedPesewas)).toEqual([220_000, 950, 50, null, null])
    for (const bad of ['-5', '9.999', 'ten', '1e5', '=1+1']) expect(typedPesewas(bad), bad).toBeNaN()
  })
})
