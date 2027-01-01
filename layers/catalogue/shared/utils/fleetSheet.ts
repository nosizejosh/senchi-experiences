/**
 * An owner's spreadsheet of cars, read into rows that can be saved (#1119,
 * D529). Pure: a file or a paste comes in as plain text cells, and every word
 * said about a cell is here. Nothing in a cell is ever run, followed or sent
 * anywhere; the server checks each car again with `vehicleProblems()`.
 */
import { areaNames, carPriceWords, cleanPlate, draftOf, needsYes, plateKey, priceOf, samePrice, typedPesewas, vehicleProblems, type CountryAreas, type DriverChoice, type PriceDraft, type PriceMode, type Sold, type VehicleInput, type VehiclePrice, type VehicleType } from './fleet'
import type { FleetRules } from './fleetRules'

/** What a column can be. `leave` is read by nobody */
export const SHEET_FIELDS = [
  { key: 'type', label: 'Type' },
  { key: 'seats', label: 'Seats for guests' },
  { key: 'make', label: 'Make' },
  { key: 'model', label: 'Model' },
  { key: 'year', label: 'Year' },
  { key: 'colour', label: 'Colour' },
  { key: 'plate', label: 'Number plate' },
  { key: 'many', label: 'How many' },
  { key: 'airCon', label: 'Air con' },
  { key: 'bigBags', label: 'Big bags' },
  { key: 'childSeats', label: 'Children\'s seats' },
  { key: 'mode', label: 'How it\'s priced' },
  { key: 'area', label: 'Area' },
  { key: 'inside', label: 'A day in its area' },
  { key: 'outside', label: 'A day outside it' },
  { key: 'driver', label: 'Driver' },
  { key: 'driverAdds', label: 'A driver adds, a day' },
  { key: 'km', label: 'A kilometre' },
  { key: 'least', label: 'Least for a trip' },
  { key: 'start', label: 'The meter starts at' }
] as const
export type SheetField = typeof SHEET_FIELDS[number]['key']
/** `makeModel`: one column with both, "Toyota Hiace" */
export type ColumnMatch = SheetField | 'makeModel' | 'leave'
export const sheetFieldLabel = (f: SheetField) => SHEET_FIELDS.find(x => x.key === f)!.label
/** In the order our own sheet has them, and what a paste with no headings is taken as */
const PRICE_FIELDS = ['mode', 'area', 'inside', 'outside', 'driver', 'driverAdds', 'km', 'least', 'start'] as const
type PriceField = typeof PRICE_FIELDS[number]

// ---- Text with commas or tabs in it: a .csv, or rows copied from a sheet

/** Cells of a .csv or a paste. The separator is whichever the first line has most of; quotes may hold it, and new lines */
export function readDelimited(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '')
  // The first line as a sheet counts lines: one inside quotes goes on
  const line = /^(?:"(?:[^"]|"")*"|[^"\n])*/.exec(t.slice(0, 20_000))![0].replace(/"(?:[^"]|"")*"/g, '')
  const sep = ['\t', ';', ','].map(s => [s, line.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0]
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (t[i + 1] === '"') cell += t[++i]
      else quoted = false
    }
    else if (c === '"' && !cell) quoted = true
    else if (c === sep) { rows.at(-1)!.push(cell); cell = '' }
    else if (c === '\n') { rows.at(-1)!.push(cell.replace(/\r$/, '')); cell = ''; rows.push([]) }
    else cell += c
  }
  rows.at(-1)!.push(cell.replace(/\r$/, ''))
  return rows.at(-1)!.length === 1 && !rows.at(-1)![0] ? rows.slice(0, -1) : rows
}

// ---- Which column is which

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036F]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
/** Tried in this order: the first that fits a heading has it, so the particular come before the general */
const HEADINGS: [ColumnMatch, RegExp][] = [
  // Other people's numbers, other units and other dates: never taken for ours
  ['leave', /\b(week|weekly|month|monthly|hour|hourly|half|usd|dollars?|euros?|gbp|tons?|tonnes?|cc|engine|load|payload|expiry|expires|renewal|date)\b|\b(year|yr) of registration\b|\bregistration year\b|\b(driver|drivers|driver s|chauffeur) (no|nos|number|numbers|contact)\b/],
  ['inside', /\b(rate|price|cost|charge|fee)\b.*\b(with|without|no) (a )?(driver|chauffeur)\b|\b(with|without|self) ?(a )?(driver?|drive|chauffeur)\b.*\b(rate|price|cost|charge|fee)\b/],
  ['leave', /\b(phone|tel|telephone|mobile|whatsapp|contact|email|licen[cs]e no|id no)\b|^(driver|owner|client|customer) ?s? name$/],
  ['makeModel', /\bmake\b.*\bmodel\b|\bmodel\b.*\bmake\b|\bbrand\b.*\bmodel\b|^(car|vehicle) (name|description|details)$|^description$/],
  ['driverAdds', /\b(driver|chauffeur)\b.*\b(add|adds|fee|cost|rate|price|charge|extra|allowance|per day|a day)\b|\b(cost|price|extra) (of|for) (a )?(driver|chauffeur)\b/],
  ['driver', /\b(driver|chauffeur|chauffeured|self drive)\b/],
  ['leave', /\b(least|minimum|min)\b.*\b(days?|age|hours?|nights?)\b/],
  ['least', /\b(least|minimum|min)\b/],
  ['start', /\b(flag ?fall|flag|starts?|starting|base|meter|metre|metered)\b.*\b(at|fare|fee|price|rate|start|starts)\b|^(flag ?fall|base)$/],
  ['km', /\b(kms?|kilomet(re|er)s?|mileage rate|distance)\b/],
  ['outside', /\b(out ?stations?|outside|out of|upcountry|up country|long distance|other regions?|regional|out town)\b/],
  ['bigBags', /\b(bags?|luggage|suitcases?|boot)\b/],
  ['childSeats', /\b(child|children|childrens|baby|kid|kids|booster|infant)\b.*\bseats?\b/],
  ['airCon', /^(a ?c|ac|air ?con|air ?condition(ed|er|ing)?)$|\bair ?con/],
  ['many', /^(qty|quantity|how many|units?|count|no of (cars|vehicles|units|buses)|number of (cars|vehicles|units|buses)|total (cars|vehicles))$/],
  ['plate', /\b(plate|plates|reg|registration|regn|number ?plate|car (no|number)|vehicle (no|number))\b/],
  ['seats', /\b(seats?|seater|seating|capacity|pax|passengers?|sits)\b/],
  ['year', /^(yr|year|yom|model year|year of (make|manufacture)|manufactured?)$|\byear\b/],
  ['colour', /\bcolou?rs?\b/],
  ['mode', /\b(how.*priced?|pricing|price type|charged? by|billing)\b/],
  ['make', /^(make|brand|manufacturer|maker)$|\b(brand|make)\b/],
  ['model', /\bmodel\b/],
  ['type', /^(type|vehicle|car|category|class|kind|body|body type|vehicle type|type of (car|vehicle)|car type)$|\b(type|category)\b/],
  ['inside', /\b(rate|price|cost|amount|charge|fee|per day|a day|daily|day|within|inside|in town|hire)\b/],
  ['area', /^(area|region|city|location|base city|town)$/]
]
const matchOf = (heading: string): ColumnMatch => {
  const h = norm(heading)
  return h ? HEADINGS.find(([, re]) => re.test(h))?.[0] ?? 'leave' : 'leave'
}
/** Which columns a row of headings names, each field once: the first column has it */
export function matchColumns(headings: string[]): ColumnMatch[] {
  const taken = new Set<ColumnMatch>()
  return headings.map((h) => {
    const f = matchOf(h)
    if (f === 'leave' || taken.has(f)) return 'leave'
    taken.add(f)
    if (f === 'makeModel') taken.add('make').add('model')
    return f
  })
}
/** The row that names the columns, in the first ten: a title or a logo above it is passed over. -1 when none does */
export function headingRow(cells: string[][]): number {
  const score = (r: string[]) => matchColumns(r).filter(f => f !== 'leave').length
  const scored = cells.slice(0, 10).map(score)
  const best = Math.max(0, ...scored)
  return best >= 3 ? scored.indexOf(best) : -1
}
/** An area named in a heading ("Accra rate"): what the day prices under it are for */
export const areaIn = (headings: string[], areas: CountryAreas | undefined) => areaNames(areas).sort((a, b) => b.length - a.length).find(a => headings.some(h => ` ${norm(h)} `.includes(` ${norm(a)} `))) ?? null

// ---- What their words mean

const YES = /^(y|yes|true|1|ok|available|✓|✔|x)$|\b(ac|a c|air ?con)\b/
const NO = /^(n|no|false|0|none|nil|-)$|\b(no|non|without|not) ?(ac|a c|air ?con)/
const TYPE_WORDS: [VehicleType['kind'], RegExp][] = [
  ['bus', /\b(bus|coach|coaster|rosa|yutong|county)\b/],
  ['minibus', /\b(mini ?bus|van|hiace|h ?1|h ?350|sprinter|urvan|trotro|tro tro|transit)\b/],
  ['big_car', /\b(big car|suv|4x4|4 x 4|4wd|jeep|pick ?up|mpv|estate|prado|land ?cruiser|cross ?over|7 seater)\b/],
  ['car', /\b(car|saloon|sedan|hatch ?back|salon|taxi|compact|small)\b/]
]
/** The type a word of theirs most likely is, from 82Brands' list; null when nothing says */
export function typeFor(word: string, types: VehicleType[]): string | null {
  const w = norm(word)
  if (!w) return null
  const named = types.find(t => [t.key, t.name, t.one, t.many].some(n => norm(n) === w))
  if (named) return named.key
  const kind = w === 'minibus' || /\bmini ?bus/.test(w) ? 'minibus' : TYPE_WORDS.find(([, re]) => re.test(w))?.[0]
  return types.find(t => t.kind === kind)?.key ?? null
}
/** With one, without one, or either: a "not" is read before the word it is about */
function driverOf(word: string): DriverChoice | undefined {
  const w = norm(word)
  const without = /^(no|n|none|never)$|\b(self|without|not|no driver|excluded|excluding)\b/.test(w)
  const withOne = /^(y|yes)$|\b(with|always|chauffeur|chauffeured|included|compulsory)\b/.test(w.replace(/\bnot \w+/g, '')) || (/\bdriver\b/.test(w) && !without)
  return /\b(optional|either|both|with or without|can be|on request)\b/.test(w) || (without && withOne) ? 'optional' : without ? 'never' : withOne ? 'always' : undefined
}
const MODE: [PriceMode, RegExp][] = [['meter', /\bmet(er|re|ered)\b/], ['km', /\b(km|kms|kilomet(re|er)s?|distance)\b/], ['day', /\b(day|daily|per day|hire)\b/]]

// ---- Rows

export type SheetCells = Partial<Record<SheetField, string>>
/** One car of the file: the row it came from, and what its cells say (none: it doesn't say; empty: its owner emptied it). `saidMore`: its row said several, and this one has no plate */
export interface SheetRow { key: string, n: number, cells: SheetCells, saidMore?: number, sameAs?: string | null }

/** Makes of two words; any other make is the first */
const TWO_WORD_MAKES = /^(land rover|range rover|mercedes[ -]benz|great wall|alfa romeo|aston martin)\b/i
const bothIn = (v: string): Pick<SheetCells, 'make' | 'model'> => {
  const make = TWO_WORD_MAKES.exec(v)?.[0] ?? v.split(' ')[0]!
  const model = v.slice(make.length).trim()
  return { make, ...(model ? { model } : {}) }
}

const MANY_MOST = 50
/** Several plates in one cell: "GT 1-20, GT 2-20". Only when every part is one: "GT 5512/20" is one plate written badly */
const platesIn = (cell: string) => {
  const parts = cell.split(/[,;/&\n]|\band\b/i).map(p => p.trim()).filter(Boolean)
  return parts.length > 1 && parts.every(cleanPlate) ? parts : [cell.replace(/\s+/g, ' ').trim()].filter(Boolean)
}
const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
/** "3", "3 cars", "x3", "Three": how many; null when it can't be read, or is none, or more than a row is likely to be */
export function manyOf(cell: string): number | null {
  const w = norm(cell.replace(/\.0+$/, '')).replace(/\b(cars?|units?|vehicles?|nos?|pcs|buses|vans)\b/g, '').replace(/^x ?| ?x$/g, '').trim()
  const n = NUMBERS.includes(w) ? NUMBERS.indexOf(w) + 1 : /^\d{1,4}$/.test(w) ? Number(w) : 0
  return n >= 1 && n <= MANY_MOST ? n : null
}
/** One row that is several cars: the first keeps its plate, and the others are asked theirs */
export const severalOf = (row: SheetRow, n: number): SheetRow[] => Array.from({ length: n }, (_, k) => {
  const { many: _many, ...cells } = row.cells
  return k ? { key: `${row.key}+${k}`, n: row.n, cells: { ...cells, plate: '' }, saidMore: n } : { ...row, cells }
})
/** An example row of our own sheet, left in */
const isExample = (c: SheetCells) => /^example/i.test(c.plate ?? '')

/** The cars a file's rows say, one each: "3" in How many, or three plates in a cell, is three cars. `passed`: rows with words in them that aren't a car, such as a total */
export function carsIn(cells: string[][], headingAt: number, match: ColumnMatch[]): { cars: SheetRow[], passed: number[] } {
  const out: SheetRow[] = []
  const passed: number[] = []
  cells.slice(headingAt + 1).forEach((row, i) => {
    const c: SheetCells = {}
    match.forEach((f, col) => { const v = (row[col] ?? '').replace(/\s+/g, ' ').trim(); if (v && f === 'makeModel') Object.assign(c, bothIn(v)); else if (v && f !== 'leave') c[f as SheetField] = v })
    if (!Object.keys(c).length || isExample(c)) return
    // A heading between groups, or a total: whatever it adds up, it has no plate, and no make and model of its own
    if (!c.plate && ((!c.make && !c.model && (!c.type || !c.seats)) || row.some(v => /^(grand |sub ?-?)?totals?\b/i.test(v.trim())))) { passed.push(headingAt + 2 + i); return }
    const { many, ...car } = c
    const plates = c.plate ? platesIn((row[match.indexOf('plate')] ?? '')) : []
    const said = many ? manyOf(many) : 1
    const n = Math.max(said ?? 1, plates.length, 1)
    const line = headingAt + 2 + i
    for (let k = 0; k < n; k++) out.push({ key: `${line}.${k}`, n: line, cells: { ...car, plate: plates[k] ?? '', ...(said === null ? { many } : {}) }, ...(n > 1 && !plates[k] ? { saidMore: n } : {}) })
  })
  return { cars: out, passed }
}

/** Their words for a type, how many cars each is, and our guess */
export function typeWordsIn(rows: SheetRow[], types: VehicleType[]): { word: string, cars: number, type: string | null }[] {
  const by = new Map<string, number>()
  for (const r of rows) if (r.cells.type) by.set(r.cells.type, (by.get(r.cells.type) ?? 0) + 1)
  return [...by].map(([word, cars]) => ({ word, cars, type: typeFor(word, types) })).sort((a, b) => b.cars - a.cars)
}

// ---- A row, checked

/** What a car on the list is now, as its owner last asked for it: `id` and `seenAt` are what a save names */
export interface ListedCar extends VehicleInput { id: string, seenAt: string }
export interface SheetContext {
  types: VehicleType[], areas: CountryAreas, limits: FleetRules, thisYear: number
  /** Their word for a type → ours */
  typeWords: Record<string, string | null>
  /** Which area day prices are for, where a row doesn't say */
  area: string
  /** They said so for this file, so it counts for cars already priced too */
  areaSaid?: boolean
  /** What they said of a file with no column for it */
  driver?: DriverChoice
  driverAdds?: string
  cars: ListedCar[]
  /** Plates already saved from this same file: in it, though their rows are gone */
  saved?: string[]
}
/** `offer`: a button that puts a value in the cell */
export interface CellProblem { message: string, offer?: { label: string, value: string } }
export type CellProblems = Partial<Record<SheetField, CellProblem>>

const digits = (s: string) => /^\d{1,4}(?:\.0+)?$/.test(s) ? Math.round(Number(s)) : null
/** "14", "14 seater", "14 pax": a number. "14+1": the driver was counted */
function seatsOf(s: string): number | CellProblem {
  const plus = /^(\d{1,3})\s*\+\s*\d{1,2}\b/.exec(s)
  if (plus) return { message: 'Guests only, not the driver', offer: { label: `Use ${plus[1]}`, value: plus[1]! } }
  const n = digits(s.replace(/\s*(-?\s*seater|seats?|pax|passengers?|people)\.?$/i, ''))
  return n ?? { message: 'Seats must be a number' }
}

/** The price a row's cells say, `null` for none, and what is wrong with them */
function rowPrice(c: SheetCells, x: SheetContext, now: VehiclePrice | null): { price: VehiclePrice | null, problems: CellProblems } {
  const problems: CellProblems = {}
  if (!PRICE_FIELDS.some(f => f !== 'area' && f !== 'driver' && c[f])) return { price: now, problems }
  const byDay = !!(c.inside || c.outside)
  const byKm = !!c.km
  let mode = c.mode ? MODE.find(([, re]) => re.test(norm(c.mode!)))?.[0] : undefined
  if (c.mode && !mode) return { price: now, problems: { mode: { message: 'By the day, by distance, or on a meter?' } } }
  if (!mode) {
    // A least charge beside a day price is the day's own rule, which we have no place for: the day price stands
    if (byDay && (byKm || c.start)) return { price: now, problems: { mode: { message: 'A car has one price. By the day, or by distance?', offer: { label: 'By the day', value: 'By the day' } } } }
    mode = byDay ? 'day' : c.start ? 'meter' : 'km'
  }
  const was = now?.mode === mode ? draftOf(now, x.area) : { ...draftOf(null, x.area), ...(x.driver ? { driver: x.driver, driverAdds: x.driverAdds ?? '' } : {}) }
  const driver = c.driver ? driverOf(c.driver) : was.driver
  if (!driver) problems.driver = { message: 'Always, optional or never?' }
  const area = c.area ? areaNames(x.areas).find(a => norm(a) === norm(c.area!)) : x.areaSaid && byDay ? x.area : was.area
  if (mode === 'day' && !area) problems.area = { message: c.area ? 'We don\'t have that area' : 'Which area?' }
  const draft: PriceDraft = { mode, area: area ?? '', inside: c.inside ?? was.inside, outside: c.outside ?? was.outside, driver: driver ?? 'always', driverAdds: c.driverAdds ?? was.driverAdds, km: c.km ?? was.km, least: c.least ?? was.least, start: c.start ?? was.start, meterKm: c.km ?? was.meterKm, /** An hour's waiting has no column (#1121): a car's own stays */ wait: was.wait }
  const used: PriceField[] = mode === 'day' ? ['inside', 'outside', ...(driver === 'optional' ? ['driverAdds' as const] : [])] : mode === 'km' ? ['km', 'least'] : ['start', 'km']
  for (const f of used) {
    const text = draft[f === 'km' && mode === 'meter' ? 'meterKm' : f as 'inside']
    const n = typedPesewas(text)
    if (n !== null && !(n > 0)) problems[f] = { message: 'An amount in cedis' }
    else if (n === null && f !== 'inside' && f !== 'outside') problems[f] = { message: f === 'driverAdds' ? 'What a driver adds a day' : 'An amount in cedis' }
  }
  if (mode === 'day' && !draft.inside && !draft.outside) problems.inside = { message: 'A day inside it, outside it, or both' }
  return { price: priceOf(draft), problems }
}

/** Two cars that would be told apart only by their plates */
const alike = (a: Pick<VehicleInput, 'make' | 'model' | 'year'>, b: Pick<VehicleInput, 'make' | 'model' | 'year'>) => norm(a.make) === norm(b.make) && norm(a.model) === norm(b.model) && a.year === b.year

export interface CheckedRow {
  row: SheetRow
  /** needs: something must be put right first. Otherwise it is added, changes a car, or changes nothing */
  what: 'needs' | 'add' | 'change' | 'same'
  car: VehicleInput
  problems: CellProblems
  /** The car on the list it is, by its plate */
  is?: ListedCar
  /** What changes, old and new, in words */
  changed: { field: SheetField, before: string, after: string }[]
  /** Cars on the list that it may be with a new plate, the same colour first */
  maybe?: ListedCar[]
}
const WHAT: [SheetField, keyof VehicleInput][] = [['type', 'type'], ['seats', 'seats'], ['make', 'make'], ['model', 'model'], ['year', 'year'], ['colour', 'colour'], ['plate', 'plate'], ['airCon', 'airCon'], ['bigBags', 'bigBags'], ['childSeats', 'childSeats']]

/** Every row against the cars already there: what it will do, and each cell that stops it. An empty cell changes nothing on a car that is there */
export function checkRows(rows: SheetRow[], x: SheetContext): { rows: CheckedRow[], left: ListedCar[] } {
  const keyOf = (r: SheetRow) => { const p = cleanPlate(r.cells.plate ?? ''); return p ? plateKey(p) : null }
  const inFile = new Map<string, SheetRow>()
  for (const r of rows) { const k = keyOf(r); if (k && !inFile.has(k)) inFile.set(k, r) }
  const done = new Set((x.saved ?? []).map(plateKey))
  const byPlate = new Map(x.cars.map(c => [plateKey(c.plate), c]))
  const renamed = new Set(rows.map(r => r.sameAs).filter(Boolean))
  const typeName = (key: string) => x.types.find(t => t.key === key)?.name ?? key
  const show = (f: keyof VehicleInput, v: unknown) => f === 'type' ? typeName(String(v)) : typeof v === 'boolean' ? v ? 'Yes' : 'No' : String(v)
  const out = rows.map((row): CheckedRow => {
    const c = row.cells
    const key = keyOf(row)
    const is = row.sameAs ? x.cars.find(v => v.id === row.sameAs) : key && row.sameAs !== null ? byPlate.get(key) : undefined
    const problems: CellProblems = {}
    const seats = c.seats ? seatsOf(c.seats) : (c.seats === undefined ? is?.seats : undefined) ?? { message: 'How many guests?' }
    const year = c.year ? digits(c.year) : (c.year === undefined ? is?.year : undefined) ?? null
    const count = (f: 'bigBags' | 'childSeats') => {
      const n = c[f] ? NO.test(norm(c[f]!)) ? 0 : digits(c[f]!) : is?.[f] ?? 0
      if (n === null) problems[f] = { message: 'A number' }
      return n ?? 0
    }
    const ac = c.airCon ? norm(c.airCon) : null
    if (ac && !YES.test(ac) && !NO.test(ac)) problems.airCon = { message: 'Yes or no?' }
    const { price, problems: dear } = rowPrice(c, x, is?.price ?? null)
    const type = c.type ? x.typeWords[c.type] ?? typeFor(c.type, x.types) ?? '' : (c.type === undefined ? is?.type : undefined) ?? ''
    const car: VehicleInput = {
      type, seats: typeof seats === 'number' ? seats : 0, make: c.make ?? is?.make ?? '', model: c.model ?? is?.model ?? '', year: year ?? 0, colour: c.colour ?? is?.colour ?? '',
      // The same plate written another way stays as it is on the list
      plate: is && key === plateKey(is.plate) ? is.plate : cleanPlate(c.plate ?? '') ?? c.plate ?? is?.plate ?? '', airCon: ac ? YES.test(ac) && !NO.test(ac) : is?.airCon ?? false, bigBags: count('bigBags'), childSeats: count('childSeats'), price
    }
    // Against seats nobody has given yet, children's seats are always too many
    for (const p of vehicleProblems(car, x)) if (p.field !== 'price' && (p.field !== 'childSeats' || typeof seats === 'number')) problems[p.field] ??= { message: p.message.replace(/\.$/, '') }
    // What isn't being changed is nobody's mistake: a rule made since, or a year gone by, stops nothing else (as changeVehicle() has it)
    if (is) for (const f of ['type', 'seats', 'make', 'model', 'year', 'colour', 'plate', 'bigBags', 'childSeats'] as const) if (c[f] !== '' && is[f] === car[f] && (f !== 'childSeats' || is.seats === car.seats)) delete problems[f]
    if (typeof seats !== 'number') problems.seats = seats
    if (c.year && year === null) problems.year = { message: 'A year, such as 2019' }
    if (c.many) problems.many = { message: 'How many of these? Type a number, up to 50' }
    Object.assign(problems, dear)
    // What the server would say about the price, where no cell has been named for it yet
    if (price && !Object.keys(dear).length && !(is && samePrice(is.price, price))) {
      const said = vehicleProblems(car, x).find(p => p.field === 'price')
      if (said) problems[price.mode === 'day' ? price.insidePesewas != null || price.outsidePesewas == null ? 'inside' : 'outside' : price.mode === 'km' ? 'km' : 'start'] = { message: said.message.replace(/\.$/, '') }
    }
    if (row.saidMore && !c.plate) problems.plate = { message: `The file says ${row.saidMore} of these. Type this one's plate` }
    if (key && inFile.get(key) !== row) problems.plate = { message: `Row ${inFile.get(key)!.n} has this plate too` }
    if (key && !row.sameAs && done.has(key)) problems.plate = { message: 'A row you have saved has this plate' }
    if (row.sameAs !== undefined && key && byPlate.has(key) && byPlate.get(key)!.id !== row.sameAs) problems.plate = { message: 'Another of your cars has this plate' }
    const maybe = !is && key && row.sameAs === undefined && !problems.make && !problems.model && !problems.year
      ? x.cars.filter(v => alike(v, car) && !inFile.has(plateKey(v.plate)) && !done.has(plateKey(v.plate)) && !renamed.has(v.id)).sort((p, q) => Number(norm(q.colour) === norm(car.colour)) - Number(norm(p.colour) === norm(car.colour)))
      : []
    const changed = is
      ? [
          ...WHAT.filter(([, f]) => f === 'plate' ? plateKey(is.plate) !== plateKey(car.plate) : f === 'make' || f === 'model' || f === 'colour' ? norm(String(is[f])) !== norm(String(car[f])) : is[f] !== car[f]).map(([field, f]) => ({ field, before: show(f, is[f]), after: show(f, car[f]) })),
          ...(samePrice(is.price, car.price) ? [] : [{ field: 'mode' as SheetField, before: carPriceWords(is.price), after: carPriceWords(car.price) }])
        ]
      : []
    const needs = Object.keys(problems).length > 0 || maybe.length > 0
    return { row, what: needs ? 'needs' : is ? changed.length ? 'change' : 'same' : 'add', car, problems, ...(is ? { is } : {}), changed, ...(maybe.length ? { maybe } : {}) }
  })
  const met = new Set(out.map(r => r.is?.id).filter(Boolean))
  return { rows: out, left: x.cars.filter(c => !met.has(c.id) && !done.has(plateKey(c.plate))) }
}

/** The columns of the sheet on the page. Prices are set beside it, for one car or several */
export const GRID_FIELDS = ['type', 'seats', 'make', 'model', 'year', 'colour', 'plate', 'airCon', 'bigBags', 'childSeats'] as const satisfies readonly SheetField[]
/** Cells pasted at a row and column: what was there is written over, and rows are added for what runs past the end */
export function pasteAt(rows: SheetCells[], at: number, column: number, cells: string[][], types: VehicleType[]): SheetCells[] {
  const out = rows.map(r => ({ ...r }))
  cells.forEach((line, i) => {
    const row = out[at + i] ??= {}
    line.forEach((v, j) => {
      const f = GRID_FIELDS[column + j]
      if (!f) return
      const word = v.replace(/\s+/g, ' ').trim()
      // A word that isn't ours stays, to be put right
      row[f] = f === 'type' ? typeFor(word, types) ?? word : f === 'airCon' && word ? NO.test(norm(word)) ? 'No' : YES.test(norm(word)) ? 'Yes' : word : word
    })
  })
  return out
}
/** A car as the sheet on the page shows it */
export const gridCells = (c: VehicleInput): SheetCells => ({ type: c.type, seats: String(c.seats), make: c.make, model: c.model, year: String(c.year), colour: c.colour, plate: c.plate, airCon: c.airCon ? 'Yes' : 'No', bigBags: String(c.bigBags), childSeats: String(c.childSeats) })

/** What a save sends: a car that is there by its id and the version read, a new one by nothing */
export interface SheetSave { key: string, id?: string, seenAt?: string, car: VehicleInput }
export const savesOf = (rows: CheckedRow[]): SheetSave[] => rows.filter(r => r.what === 'add' || r.what === 'change').map(r => ({ key: r.row.key, ...(r.is ? { id: r.is.id, seenAt: r.is.seenAt } : {}), car: r.car }))
/** Does any of them change what guests are sold: 82Brands' yes for a partner, a reason and two-step sign-in for a host */
export const changesSold = (r: CheckedRow) => !!r.is && needsYes(r.is as Sold, r.car as Sold).length > 0

// ---- Our own sheet

/** The headings of the sheet we give, every one of which `matchColumns()` reads back */
export const OUR_COLUMNS: { field: SheetField, heading: string }[] = [
  { field: 'type', heading: 'Type' }, { field: 'seats', heading: 'Seats for guests' }, { field: 'make', heading: 'Make' }, { field: 'model', heading: 'Model' }, { field: 'year', heading: 'Year' }, { field: 'colour', heading: 'Colour' }, { field: 'plate', heading: 'Number plate' },
  { field: 'airCon', heading: 'Air con' }, { field: 'bigBags', heading: 'Big bags' }, { field: 'childSeats', heading: 'Children\'s seats' },
  { field: 'mode', heading: 'How it\'s priced' }, { field: 'area', heading: 'Area' }, { field: 'inside', heading: 'A day in its area' }, { field: 'outside', heading: 'A day outside it' }, { field: 'driver', heading: 'Driver' }, { field: 'driverAdds', heading: 'A driver adds, a day' }, { field: 'km', heading: 'A kilometre' }, { field: 'least', heading: 'Least for a trip' }, { field: 'start', heading: 'The meter starts at' }
]
const MODE_WORDS: Record<PriceMode, string> = { day: 'By the day', km: 'By distance', meter: 'On a meter' }
const DRIVER_WORDS: Record<DriverChoice, string> = { always: 'Always', optional: 'Optional', never: 'Never' }
/** A car as our sheet writes it: read back, it changes nothing */
export function rowFor(car: VehicleInput, types: VehicleType[]): string[] {
  const d = draftOf(car.price, '')
  const p = car.price
  const c: SheetCells = {
    type: types.find(t => t.key === car.type)?.name ?? '', seats: String(car.seats), make: car.make, model: car.model, year: String(car.year), colour: car.colour, plate: car.plate,
    airCon: car.airCon ? 'Yes' : 'No', bigBags: String(car.bigBags), childSeats: String(car.childSeats),
    ...(p ? { mode: MODE_WORDS[p.mode], ...(p.mode === 'day' ? { area: d.area || p.area, inside: d.inside, outside: d.outside, driver: DRIVER_WORDS[p.driver], driverAdds: d.driverAdds } : { km: p.mode === 'km' ? d.km : d.meterKm, least: d.least, start: d.start }) } : {})
  }
  return OUR_COLUMNS.map(o => c[o.field] ?? '')
}
/** The two example rows, when there is no car yet. Their plates begin with EXAMPLE, so a file sent back with them still in adds neither */
export function exampleRows(types: VehicleType[], area: string): string[][] {
  const base = { airCon: true, childSeats: 0 }
  const of = (kind: VehicleType['kind']) => types.find(t => t.kind === kind)?.key ?? types[0]?.key ?? ''
  return [
    { ...base, type: of('minibus'), seats: 14, make: 'Toyota', model: 'Hiace', year: 2019, colour: 'White', plate: 'EXAMPLE 1', bigBags: 8, price: { mode: 'day' as const, area, insidePesewas: 150_000, outsidePesewas: 220_000, driver: 'always' as const, driverPesewas: null } },
    { ...base, type: of('car'), seats: 4, make: 'Kia', model: 'Rio', year: 2021, colour: 'Silver', plate: 'EXAMPLE 2', bigBags: 2, price: { mode: 'km' as const, kmPesewas: 900, leastPesewas: 15_000 } }
  ].map(c => rowFor(c, types))
}
