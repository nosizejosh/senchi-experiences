/**
 * Cars for hire (#1118, D527, D528): an owner's vehicles, the one way each is
 * priced, its papers, which can go today, and what guests choose between.
 * Pure, shared by the server and the pages; tests/unit/catalogue/fleet.test.ts.
 * docs/code/97-fleet.md
 */
import type { FleetRules } from './fleetRules'
import { formatCedis } from './money'
import { VEHICLE_KINDS, VEHICLES, type VehicleKind } from './vehicles'

// ---- The lists 82Brands keeps in System

/** A type of vehicle as owners and guests read it. `kind` is which of the four it is drawn and sold as (D419) */
export interface VehicleType { key: string, name: string, one: string, many: string, kind: VehicleKind }
export const DEFAULT_VEHICLE_TYPES: VehicleType[] = VEHICLE_KINDS.map(k => ({ key: k, ...VEHICLES[k], kind: k }))
export const FLEET_TYPES_MOST = 20

/** The cities and regions an owner picks from, by country (two letters) */
export interface CountryAreas { name: string, cities: string[], regions: string[] }
export type FleetAreas = Record<string, CountryAreas>
/** Ghana's six metropolitan assemblies and sixteen regions (checked 1 Jan 2027) */
export const AREAS_START: FleetAreas = {
  GH: {
    name: 'Ghana',
    cities: ['Accra', 'Cape Coast', 'Kumasi', 'Sekondi-Takoradi', 'Tamale', 'Tema'],
    regions: ['Ahafo', 'Ashanti', 'Bono', 'Bono East', 'Central', 'Eastern', 'Greater Accra', 'North East', 'Northern', 'Oti', 'Savannah', 'Upper East', 'Upper West', 'Volta', 'Western', 'Western North']
  }
}
export const FLEET_HOME = 'GH'
const AREAS_MOST = 100

/** Letters in any language, digits and the marks a place or a car's name has; so never a link, markup or a handle */
const PLAIN = /^[\p{L}\p{N}][\p{L}\p{N} .,'’&()/+-]*$/u
const plain = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max && PLAIN.test(v.trim()) && !/www\.|https?:|\.(?:com|gh|net|org)\b/i.test(v)
const same = (a: string) => a.trim().replace(/\s+/g, ' ').toLowerCase()

export function typesProblem(types: unknown): string | null {
  if (!Array.isArray(types) || !types.length) return 'Keep at least one type.'
  if (types.length > FLEET_TYPES_MOST) return `Keep at most ${FLEET_TYPES_MOST} types.`
  const keys = new Set<string>()
  const names = new Set<string>()
  for (const t of types as VehicleType[]) {
    if (!t || !/^[a-z][a-z0-9_]{1,30}$/.test(String(t.key))) return 'A type has no short name of its own.'
    if (!plain(t.name, 30) || !plain(t.one, 30) || !plain(t.many, 30)) return 'Give each type a name, and how one and many are said.'
    if (!(VEHICLE_KINDS as readonly string[]).includes(t.kind)) return `Say what ${t.name} looks most like: a car, a big car, a minibus or a bus.`
    if (keys.has(t.key) || names.has(same(t.name))) return `${t.name} is there twice.`
    keys.add(t.key)
    names.add(same(t.name))
  }
  return null
}

export function areasProblem(areas: unknown): string | null {
  const countries = areas && typeof areas === 'object' && !Array.isArray(areas) ? Object.entries(areas as FleetAreas) : []
  if (!countries.length) return 'Keep at least one country.'
  for (const [code, c] of countries) {
    if (!/^[A-Z]{2}$/.test(code)) return 'A country goes by its two letters, such as GH.'
    if (!plain(c?.name, 60)) return 'Name each country.'
    if (!Array.isArray(c.cities) || !Array.isArray(c.regions)) return `${c.name}: send its cities and regions.`
    if (!c.cities.length && !c.regions.length) return `${c.name}: add a city or a region.`
    if (c.cities.length + c.regions.length > AREAS_MOST) return `${c.name}: keep at most ${AREAS_MOST} places.`
    // A city and its region may share a name; two of one kind can't
    for (const list of [c.cities, c.regions]) {
      const seen = new Set<string>()
      for (const a of list) {
        if (!plain(a, 60)) return `${c.name}: a place has no name, or one with marks it can't have.`
        if (seen.has(same(a))) return `${c.name}: ${a.trim()} is there twice.`
        seen.add(same(a))
      }
    }
  }
  return null
}
export const areaNames = (c: CountryAreas | undefined) => c ? [...new Set([...c.cities, ...c.regions])] : []

export const typeOf = (types: VehicleType[], key: string): VehicleType => types.find(t => t.key === key) ?? DEFAULT_VEHICLE_TYPES.find(t => t.key === key) ?? { key, name: 'Vehicle', one: 'vehicle', many: 'vehicles', kind: 'car' }

// ---- Its number plate

/** What makes two plates the same one, however they were typed: letters and digits alone */
export const plateKey = (plate: string) => plate.toUpperCase().replace(/[^A-Z0-9]/g, '')
/**
 * A plate as it is kept, or null when it isn't one. Loose on purpose: Ghana's
 * plates end in a year (GT 5512-20) and, from February 2027, in a zone
 * (GR 3350-AD); other countries' differ again.
 */
export function cleanPlate(typed: string): string | null {
  const p = typed.toUpperCase().trim().replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ')
  const key = plateKey(p)
  return /^[A-Z0-9][A-Z0-9 -]*$/.test(p) && key.length >= 4 && key.length <= 12 && /\d/.test(key) && /[A-Z]/.test(key) ? p : null
}

// ---- The one way it is priced (D528)

export type DriverChoice = 'always' | 'optional' | 'never'
/** One of three, and only one: a price by the day has no kilometre in it. Pesewas */
export type VehiclePrice =
  | { mode: 'day', area: string, insidePesewas: number | null, outsidePesewas: number | null, driver: DriverChoice, driverPesewas: number | null }
  | { mode: 'km', kmPesewas: number, leastPesewas: number, /** An hour of waiting, for a guest it brings back (#1121, D531); none: it doesn't wait */ waitPesewas?: number | null }
  | { mode: 'meter', startPesewas: number, kmPesewas: number, waitPesewas?: number | null }
export type PriceMode = VehiclePrice['mode']
export const PRICE_MODES: { value: PriceMode, label: string }[] = [{ value: 'day', label: 'By the day' }, { value: 'km', label: 'By distance' }, { value: 'meter', label: 'On a meter' }]
export const DRIVER_CHOICES: { value: DriverChoice, label: string }[] = [{ value: 'always', label: 'Always' }, { value: 'optional', label: 'Optional' }, { value: 'never', label: 'Never' }]
const KEYS: Record<PriceMode, string[]> = {
  day: ['mode', 'area', 'insidePesewas', 'outsidePesewas', 'driver', 'driverPesewas'],
  km: ['mode', 'kmPesewas', 'leastPesewas', 'waitPesewas'],
  meter: ['mode', 'startPesewas', 'kmPesewas', 'waitPesewas']
}
/** A product's own ceiling (products/[id].patch.ts) */
const MOST = 100_000_000
const amount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= MOST

/** Why a price can't be kept, or null */
export function carPriceProblem(p: VehiclePrice, areas: CountryAreas | undefined): string | null {
  const keys = KEYS[p?.mode]
  if (!keys) return 'Choose how you price this car.'
  if (Object.entries(p).some(([k, v]) => !keys.includes(k) && v != null)) return 'A car is priced one way: by the day, by distance or on a meter.'
  if (p.mode !== 'day' && p.waitPesewas != null && !amount(p.waitPesewas)) return 'Give the price of an hour of waiting, or leave it empty if it doesn\'t wait.'
  if (p.mode === 'km') return !amount(p.kmPesewas) ? 'Give the price of a kilometre.' : !amount(p.leastPesewas) ? 'Give the least you\'d take for a trip.' : null
  if (p.mode === 'meter') return !amount(p.startPesewas) ? 'Say what the meter starts at.' : !amount(p.kmPesewas) ? 'Give the meter\'s price of a kilometre.' : null
  if (!areaNames(areas).includes(p.area)) return 'Choose an area from the list.'
  if (p.insidePesewas == null && p.outsidePesewas == null) return 'Give a price for a day, inside the area or outside it.'
  if ([p.insidePesewas, p.outsidePesewas].some(v => v != null && !amount(v))) return 'A price for a day must be more than nothing.'
  if (!DRIVER_CHOICES.some(d => d.value === p.driver)) return 'Say whether it comes with a driver.'
  if (p.driver === 'optional' ? !amount(p.driverPesewas) : p.driverPesewas != null) return p.driver === 'optional' ? 'Say what a driver adds a day.' : 'What a driver adds is only for a car whose driver is optional.'
  return null
}

/** A price with its keys in one order and none that are empty, so two that say the same are the same */
/** The same for two prices that are the same, however they were stored */
export const priceKey = (p: VehiclePrice | null) => p ? JSON.stringify(KEYS[p.mode].map(k => (p as unknown as Record<string, unknown>)[k] ?? null)) : ''
export const samePrice = (a: VehiclePrice | null, b: VehiclePrice | null) => priceKey(a) === priceKey(b)

/** Only its own way's numbers, in order: what is stored. No waiting is left out, as in a price from before there was any (#1121) */
export const tidyPrice = (p: VehiclePrice): VehiclePrice => Object.fromEntries(KEYS[p.mode].map(k => [k, (p as unknown as Record<string, unknown>)[k] ?? null] as const).filter(([k, v]) => k !== 'waitPesewas' || v !== null)) as unknown as VehiclePrice

/** What the owner would be paid for a few trips, to check what was typed. Never a price anyone is charged: that is #1121's, on the server */
export function paidFor(p: VehiclePrice): { words: string, pesewas: number }[] {
  if (p.mode !== 'day') {
    const trip = (km: number) => p.mode === 'km' ? km * p.kmPesewas : p.startPesewas + km * p.kmPesewas
    const least = p.mode === 'km' ? p.leastPesewas : 0
    return [
      ...[60, 10].map(n => ({ words: `A ${n} km trip`, pesewas: Math.max(trip(n), least) })),
      // There and back: as one drive, so a meter starts once (D531)
      ...(p.waitPesewas ? [{ words: '60 km, 3 hours\' wait, and back', pesewas: Math.max(trip(120) + 3 * p.waitPesewas, least) }] : [])
    ]
  }
  const alone = p.driver === 'optional' ? ', no driver' : ''
  const out: { words: string, pesewas: number }[] = []
  const both = (words: string, pesewas: number | null) => {
    if (pesewas == null) return
    out.push({ words: words + alone, pesewas })
    if (p.driver === 'optional' && out.length === 1) out.push({ words: 'The same, with a driver', pesewas: pesewas + (p.driverPesewas ?? 0) })
  }
  both(`A day in ${p.area}`, p.insidePesewas)
  both(p.insidePesewas == null ? `A day outside ${p.area}` : 'A day outside it', p.outsidePesewas)
  return out
}

export function carPriceWords(p: VehiclePrice | null): string {
  if (!p) return 'No price yet'
  const waits = p.mode !== 'day' && p.waitPesewas ? `. ${formatCedis(p.waitPesewas)} an hour of waiting` : ''
  if (p.mode === 'km') return `${formatCedis(p.kmPesewas)} a kilometre, ${formatCedis(p.leastPesewas)} at least${waits}`
  if (p.mode === 'meter') return `On a meter: starts at ${formatCedis(p.startPesewas)}, then ${formatCedis(p.kmPesewas)} a kilometre${waits}`
  const inside = p.insidePesewas != null ? `${formatCedis(p.insidePesewas)} a day in ${p.area}` : null
  const outside = p.outsidePesewas != null ? inside ? `${formatCedis(p.outsidePesewas)} outside it` : `${formatCedis(p.outsidePesewas)} a day outside ${p.area}` : null
  return [inside, outside].filter(Boolean).join(', ') + (p.driver === 'optional' ? `. A driver adds ${formatCedis(p.driverPesewas)}` : p.driver === 'never' ? '. No driver' : '')
}

/** Who pays for fuel: on a day's hire it is a setting, and the guest's by default; a trip's price has it in */
export const fuelWords = (p: VehiclePrice, r: Pick<FleetRules, 'dayFuel'>) => p.mode === 'day' && r.dayFuel !== 'owner' ? 'The guest pays for fuel.' : 'Fuel is in the price.'

// ---- Its papers, and whether it can go (D166)

export const CAR_PAPERS = {
  insurance: { label: 'Insurance', words: 'insurance', needs: 'needsInsurance' },
  roadworthy: { label: 'Roadworthy certificate, DVLA', words: 'roadworthy certificate', needs: 'needsRoadworthy' }
} as const
export type CarPaperKind = keyof typeof CAR_PAPERS
export const CAR_PAPER_KEYS = Object.keys(CAR_PAPERS) as CarPaperKind[]
/** What a car needs before it can go, as System → Cars for hire has it now: its papers, and a driver until the insurer says guests may drive */
export interface CarNeeds { papers: readonly CarPaperKind[], selfDrive: boolean }
export const carNeeds = (r: FleetRules): CarNeeds => ({ papers: CAR_PAPER_KEYS.filter(k => r[CAR_PAPERS[k].needs] === 'yes'), selfDrive: r.selfDrive === 'yes' })

export interface FleetPaper { kind: string, expiresOn: string, checked: boolean }
export interface FleetCar { id: string, type: string, seats: number, price: VehiclePrice | null, offRoad: boolean, retired: boolean, cleared: boolean, papers: FleetPaper[] }
export type WhyNot = 'retired' | 'off_road' | 'no_price' | 'not_cleared' | 'self_drive' | 'paper_missing' | 'paper_unchecked' | 'paper_out'
export type Goes = { ok: true } | { ok: false, why: WhyNot, kind?: CarPaperKind, on?: string }

/** Can this car be sent on a day: on the road, looked at, priced, and every paper it needs checked and in date, its last day included */
export function carGoes(c: FleetCar, needs: CarNeeds, onDay: string): Goes {
  if (c.retired) return { ok: false, why: 'retired' }
  if (c.offRoad) return { ok: false, why: 'off_road' }
  // First: no paper puts it on sale while this stands
  if (c.price?.mode === 'day' && c.price.driver === 'never' && !needs.selfDrive) return { ok: false, why: 'self_drive' }
  for (const kind of needs.papers) {
    const mine = c.papers.filter(p => p.kind === kind)
    if (mine.some(p => p.checked && p.expiresOn >= onDay)) continue
    if (mine.some(p => !p.checked && p.expiresOn >= onDay)) return { ok: false, why: 'paper_unchecked', kind }
    const last = mine.map(p => p.expiresOn).sort().at(-1)
    return last ? { ok: false, why: 'paper_out', kind, on: last } : { ok: false, why: 'paper_missing', kind }
  }
  if (!c.price) return { ok: false, why: 'no_price' }
  return c.cleared ? { ok: true } : { ok: false, why: 'not_cleared' }
}

/** Why a ride that follows its owner's list can't be on sale */
export const NO_CARS = 'No car on the owner\'s list can go: one must be on the road, priced, with its papers checked and in date'

export function whyNotWords(g: Goes, day: (iso: string) => string): string {
  if (g.ok) return 'It can go'
  const paper = g.kind ? CAR_PAPERS[g.kind].label : 'A paper'
  return {
    retired: 'Off your list',
    off_road: 'Off the road',
    no_price: 'Needs its price',
    not_cleared: 'Waiting for 82Brands',
    self_drive: 'Not hired without a driver yet',
    paper_missing: `Needs its ${g.kind ? CAR_PAPERS[g.kind].words : 'papers'}`,
    paper_unchecked: `${paper}: being checked`,
    paper_out: `${paper.replace(', DVLA', '')} ran out${g.on ? ` ${day(g.on)}` : ''}`
  }[g.why]
}

// ---- What guests choose between (D419)

export interface FleetChoice { type: string, seats: number, price: VehiclePrice | null, cars: string[], free: number, goes: boolean[] }
/** Cars a guest would see as the same thing are one choice, with as many free as can go */
export function fleetChoices(cars: FleetCar[], needs: CarNeeds, onDay: string): FleetChoice[] {
  const out = new Map<string, FleetChoice>()
  for (const c of cars) {
    if (c.retired) continue
    const key = `${c.type} ${c.seats} ${priceKey(c.price)}`
    const row = out.get(key) ?? { type: c.type, seats: c.seats, price: c.price, cars: [], free: 0, goes: [] }
    const { ok } = carGoes(c, needs, onDay)
    row.cars.push(c.id)
    row.goes.push(ok)
    if (ok) row.free += 1
    out.set(key, row)
  }
  return [...out.values()].sort((a, b) => a.seats - b.seats || a.type.localeCompare(b.type) || priceKey(a.price).localeCompare(priceKey(b.price)))
}

// ---- What waits for a yes once a car has had one (D292, D326)

export type Sold = Pick<FleetCar, 'type' | 'seats' | 'price'>
export const SOLD_FIELDS = ['type', 'seats', 'price'] as const
export type SoldField = typeof SOLD_FIELDS[number]
/** What guests are sold a car as: changing it asks first. Its colour or its bags don't */
export const needsYes = (now: Sold, next: Sold): SoldField[] => SOLD_FIELDS.filter(f => f === 'price' ? !samePrice(now.price, next.price) : now[f] !== next[f])

export function clearedWords(field: SoldField, before: Sold[SoldField], after: Sold[SoldField], types: VehicleType[]): string {
  const say = (v: Sold[SoldField]) => field === 'price' ? carPriceWords(v as VehiclePrice | null) : field === 'type' ? typeOf(types, String(v)).name : String(v)
  return `${{ type: 'Type', seats: 'Seats', price: 'Price' }[field]}: ${say(before)} becomes ${say(after)}`
}

// ---- What an owner types

export interface VehicleInput extends Sold { make: string, model: string, year: number, colour: string, plate: string, airCon: boolean, bigBags: number, childSeats: number }
export interface VehicleProblem { field: keyof VehicleInput, message: string }
export const VEHICLE_TEXT = { make: 40, model: 60, colour: 30 } as const
export const BIG_BAGS_MOST = 60

/** What is wrong with a car as typed, one line a field, in the form's order; empty when it can be kept */
export function vehicleProblems(v: VehicleInput, o: { types: VehicleType[], areas: CountryAreas | undefined, limits: FleetRules, thisYear: number }): VehicleProblem[] {
  const out: VehicleProblem[] = []
  const need = (field: keyof VehicleInput, ok: boolean, message: string) => {
    if (!ok) out.push({ field, message })
  }
  const whole = (n: unknown, from: number, to: number) => Number.isInteger(n) && (n as number) >= from && (n as number) <= to
  need('type', o.types.some(t => t.key === v.type), 'Choose its type.')
  need('seats', whole(v.seats, 1, o.limits.mostSeats), `Seats for guests, from 1 to ${o.limits.mostSeats}. Don't count the driver's.`)
  need('make', plain(v.make, VEHICLE_TEXT.make), 'Say who made it, such as Toyota.')
  need('model', plain(v.model, VEHICLE_TEXT.model), 'Say which model, such as Hiace.')
  // A model year runs ahead of the calendar by one
  const oldest = o.thisYear - o.limits.oldestYears
  need('year', whole(v.year, oldest, o.thisYear + 1), Number(v.year) > o.thisYear + 1 ? 'That year hasn\'t come yet.' : `The year it was made, from ${oldest}.`)
  need('colour', plain(v.colour, VEHICLE_TEXT.colour), 'Say its colour.')
  need('plate', typeof v.plate === 'string' && !!cleanPlate(v.plate), 'Type its number plate, such as GT 5512-20.')
  need('bigBags', whole(v.bigBags, 0, BIG_BAGS_MOST), `Big bags it takes, from 0 to ${BIG_BAGS_MOST}.`)
  need('childSeats', whole(v.childSeats, 0, 20) && v.childSeats <= Math.max(v.seats, 1), 'Children\'s seats, no more than its seats.')
  const price = v.price && carPriceProblem(v.price, o.areas)
  if (price) out.push({ field: 'price', message: price })
  return out
}

// ---- The price form: what is typed, in cedis, before it is a price

export interface PriceDraft { mode: PriceMode, area: string, inside: string, outside: string, driver: DriverChoice, driverAdds: string, km: string, least: string, start: string, meterKm: string, /** An hour of waiting, by distance or on a meter (#1121) */ wait: string }
/** "2,200", "GHC 9.50" and "700/day" in pesewas; null when nothing was typed, NaN when it isn't an amount. A comma is for thousands: "700,00" is asked about, not read as seventy thousand */
export function typedPesewas(typed: string): number | null {
  const t = typed.replace(/gh₵|gh¢|ghc|ghs|₵|¢|\bcedis?\b/gi, '').replace(/(?:\/|\bper\b|\ba\b)\s*(?:day|daily|km|kilomet(?:re|er)|trip)\b/gi, '').replace(/\/-\s*$/, '').replace(/\s/g, '')
  return !t ? null : /^(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,7})(?:\.\d{1,2})?$/.test(t) ? Math.round(Number(t.replace(/,/g, '')) * 100) : Number.NaN
}
const typed = (pesewas: number | null | undefined) => pesewas == null ? '' : String(pesewas / 100)
export function draftOf(p: VehiclePrice | null, area: string): PriceDraft {
  const d: PriceDraft = { mode: p?.mode ?? 'day', area, inside: '', outside: '', driver: 'always', driverAdds: '', km: '', least: '', start: '', meterKm: '', wait: '' }
  if (p?.mode === 'day') return { ...d, area: p.area, inside: typed(p.insidePesewas), outside: typed(p.outsidePesewas), driver: p.driver, driverAdds: typed(p.driverPesewas) }
  if (p?.mode === 'km') return { ...d, km: typed(p.kmPesewas), least: typed(p.leastPesewas), wait: typed(p.waitPesewas) }
  return p ? { ...d, start: typed(p.startPesewas), meterKm: typed(p.kmPesewas), wait: typed(p.waitPesewas) } : d
}
/** Left out, not null, when it is empty: a price said before there was one reads the same */
const waits = (d: PriceDraft) => d.wait.trim() ? { waitPesewas: typedPesewas(d.wait) } : {}
/** The price a draft says: only the chosen way's boxes count, whatever was typed in another's before */
export function priceOf(d: PriceDraft): VehiclePrice {
  if (d.mode === 'km') return { mode: 'km', kmPesewas: typedPesewas(d.km) ?? 0, leastPesewas: typedPesewas(d.least) ?? 0, ...waits(d) }
  if (d.mode === 'meter') return { mode: 'meter', startPesewas: typedPesewas(d.start) ?? 0, kmPesewas: typedPesewas(d.meterKm) ?? 0, ...waits(d) }
  return { mode: 'day', area: d.area, insidePesewas: typedPesewas(d.inside), outsidePesewas: typedPesewas(d.outside), driver: d.driver, driverPesewas: d.driver === 'optional' ? typedPesewas(d.driverAdds) : null }
}
