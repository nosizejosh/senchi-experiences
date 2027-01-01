import { readFileSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { AREAS_START, DEFAULT_VEHICLE_TYPES, type VehiclePrice } from '../../../layers/catalogue/shared/utils/fleet'
import { FLEET_RULES } from '../../../layers/catalogue/shared/utils/fleetRules'
import { areaIn, carsIn, changesSold, checkRows, exampleRows, headingRow, matchColumns, OUR_COLUMNS, pasteAt, readDelimited, rowFor, severalOf, savesOf, typeFor, typeWordsIn, type ListedCar, type SheetContext, type SheetRow } from '../../../layers/catalogue/shared/utils/fleetSheet'
import { readSheetFile, writeSheetFile } from '../../../layers/catalogue/app/lib/fleetFile'

/** An owner's spreadsheet of cars (#1119, D529) */
const types = DEFAULT_VEHICLE_TYPES
const day: VehiclePrice = { mode: 'day', area: 'Accra', insidePesewas: 150_000, outsidePesewas: 220_000, driver: 'always', driverPesewas: null }
const hiace: ListedCar = { id: 'h1', seenAt: '2027-01-01T00:00:00.000Z', type: 'minibus', seats: 14, make: 'Toyota', model: 'Hiace', year: 2019, colour: 'White', plate: 'GT 5512-20', airCon: true, bigBags: 8, childSeats: 2, price: day }
const ctx = (o: Partial<SheetContext> = {}): SheetContext => ({ types, areas: AREAS_START.GH!, limits: FLEET_RULES.defaults, thisYear: 2027, typeWords: {}, area: 'Accra', cars: [], ...o })
const row = (cells: SheetRow['cells'], o: Partial<SheetRow> = {}): SheetRow => ({ key: '2.0', n: 2, cells, ...o })
const good = { type: 'Van', seats: '14', make: 'Toyota', model: 'Hiace', year: '2018', colour: 'White', plate: 'GW 2210-19', inside: '1500' }
const check = (cells: SheetRow['cells'], o: Partial<SheetContext> = {}) => checkRows([row(cells)], ctx(o)).rows[0]!

describe('a file or a paste becomes cells', () => {
  it('commas, semicolons and tabs, with quotes around what holds one', () => {
    expect(readDelimited('a,b\r\n"1,500","say ""hi"""\r\n')).toEqual([['a', 'b'], ['1,500', 'say "hi"']])
    expect(readDelimited('\uFEFFType;Seats\nVan;14')).toEqual([['Type', 'Seats'], ['Van', '14']])
    expect(readDelimited('Van\t14\tWhite, old\nCar\t4\t')).toEqual([['Van', '14', 'White, old'], ['Car', '4', '']])
  })
})

describe('which column is which', () => {
  it('reads headings as owners write them', () => {
    const theirs = ['S/N', 'Vehicle', 'No. of seats', 'Brand', 'Model', 'Yr', 'Color', 'Reg. No.', 'Driver', 'Accra rate', 'Outstation', 'Qty', 'A/C', 'Driver phone']
    expect(matchColumns(theirs)).toEqual(['leave', 'type', 'seats', 'make', 'model', 'year', 'colour', 'plate', 'driver', 'inside', 'outside', 'many', 'airCon', 'leave'])
  })
  it.each([['Capacity', 'seats'], ['seats', 'seats'], ['Passengers', 'seats'], ['Year of manufacture', 'year'], ['Registration number', 'plate'], ['Car number', 'plate'], ['Price per km', 'km'], ['Price per day', 'inside'], ['Cost of driver per day', 'driverAdds'], ['Flag fall', 'start'], ['Minimum charge', 'least'], ['Air-conditioned', 'airCon'], ['Child seats', 'childSeats'], ['Luggage', 'bigBags'], ['Make & Model', 'makeModel'], ['Driver name', 'leave'], ['WhatsApp contact', 'leave'], ['', 'leave']])('%s → %s', (heading, field) => {
    expect(matchColumns([heading])).toEqual([field])
  })
  it('a field is one column\'s: the first that says it', () => {
    expect(matchColumns(['Seats', 'Capacity', 'Make and model', 'Model'])).toEqual(['seats', 'leave', 'makeModel', 'leave'])
  })
  it('finds the headings under a title, and says when there are none', () => {
    expect(headingRow([['RIDGE ROAD CARS'], [''], ['Type', 'Seats', 'Make'], ['Van', '14', 'Toyota']])).toBe(2)
    expect(headingRow([['Van', '14', 'Toyota', 'Hiace']])).toBe(-1)
  })
  it('every heading of our own sheet reads back as itself', () => {
    expect(matchColumns(OUR_COLUMNS.map(c => c.heading))).toEqual(OUR_COLUMNS.map(c => c.field))
  })
  it('an area in a heading is what the day prices are for', () => {
    expect(areaIn(['Accra rate', 'Outstation'], AREAS_START.GH)).toBe('Accra')
    expect(areaIn(['Rate in Greater Accra'], AREAS_START.GH)).toBe('Greater Accra')
    expect(areaIn(['Rate'], AREAS_START.GH)).toBeNull()
  })
  it.each([['Saloon', 'car'], ['4x4', 'big_car'], ['SUV', 'big_car'], ['Van', 'minibus'], ['Mini Bus', 'minibus'], ['Coach', 'bus'], ['Toyota Coaster', 'bus'], ['Minibus', 'minibus'], ['Big car', 'big_car'], ['Tricycle', null], ['', null]])('their word %s is our %s', (word, type) => {
    expect(typeFor(word, types)).toBe(type)
  })
})

describe('rows become cars', () => {
  const m = matchColumns(['Type', 'Seats', 'Make and model', 'Plate', 'Qty', 'Driver phone'])
  it('one row that says 3 is three cars, each asked its plate', () => {
    const cars = carsIn([['Type'], ['Van', '11', 'Hyundai H-1', 'GN 1-20', '3', '0240000000']], 0, m).cars
    expect(cars.map(c => [c.n, c.cells.plate, c.saidMore])).toEqual([[2, 'GN 1-20', undefined], [2, '', 3], [2, '', 3]])
    expect(cars[0]!.cells).toMatchObject({ make: 'Hyundai', model: 'H-1' })
  })
  it('a driver\'s phone number is nowhere in what is read', () => {
    expect(JSON.stringify(carsIn([['Type'], ['Van', '11', 'Hyundai H-1', 'GN 1-20', '', '0240000000']], 0, m).cars)).not.toContain('0240000000')
  })
  it('three plates in one cell are three cars', () => {
    expect(carsIn([['Type'], ['Van', '11', 'Hyundai H-1', 'GN 1-20, GN 2-20 & GN 3-20', '']], 0, m).cars.map(c => c.cells.plate)).toEqual(['GN 1-20', 'GN 2-20', 'GN 3-20'])
  })
  it('empty rows and our examples are passed over', () => {
    expect(carsIn([['Type'], ['', '', ''], ['Van', '14', 'Toyota Hiace', 'EXAMPLE 1']], 0, m).cars).toEqual([])
  })
  it('a two-word make stays whole', () => {
    expect(carsIn([['Type'], ['SUV', '4', 'Land Rover Discovery', 'GN 1-20']], 0, m).cars[0]!.cells).toMatchObject({ make: 'Land Rover', model: 'Discovery' })
  })
  it('counts their words for a type, the commonest first', () => {
    expect(typeWordsIn([row({ type: 'Saloon' }), row({ type: 'Van' }), row({ type: 'Van' })], types)).toEqual([{ word: 'Van', cars: 2, type: 'minibus' }, { word: 'Saloon', cars: 1, type: 'car' }])
  })
})

describe('each cell that is wrong is named, and the rest can still be saved', () => {
  it('a good row is a car to add', () => {
    const r = check(good)
    expect(r).toMatchObject({ what: 'add', problems: {}, car: { type: 'minibus', seats: 14, year: 2018, plate: 'GW 2210-19', airCon: false, price: { mode: 'day', area: 'Accra', insidePesewas: 150_000, outsidePesewas: null, driver: 'always', driverPesewas: null } } })
  })
  it.each([
    ['seats', '14+1', { message: 'Guests only, not the driver', offer: { label: 'Use 14', value: '14' } }],
    ['seats', 'many', { message: 'Seats must be a number' }],
    ['year', '2109', { message: 'That year hasn\'t come yet' }],
    ['year', 'old', { message: 'A year, such as 2019' }],
    ['plate', 'pending', { message: 'Type its number plate, such as GT 5512-20' }],
    ['colour', '=HYPERLINK("http://x.com")', { message: 'Say its colour' }],
    ['inside', 'call me', { message: 'An amount in cedis' }],
    ['inside', '-5', { message: 'An amount in cedis' }],
    ['driver', 'maybe', { message: 'Always, optional or never?' }],
    ['airCon', 'sometimes', { message: 'Yes or no?' }],
    ['area', 'Atlantis', { message: 'We don\'t have that area' }],
    ['type', 'Tricycle', { message: 'Choose its type' }]
  ] as const)('%s "%s"', (field, value, problem) => {
    const r = check({ ...good, [field]: value })
    expect(r.what).toBe('needs')
    expect(r.problems).toEqual({ [field]: problem })
  })
  it('an empty cell a new car needs is named too, each one', () => {
    expect(Object.keys(check({ type: 'Van' }).problems).sort()).toEqual(['colour', 'make', 'model', 'plate', 'seats', 'year'])
  })
  it('numbers as a person types them', () => {
    expect(check({ ...good, seats: '14 seater', inside: 'GH₵ 1,500.00', outside: '2200', airCon: 'Y', year: '2018.0' }).car).toMatchObject({ seats: 14, airCon: true, year: 2018, price: { insidePesewas: 150_000, outsidePesewas: 220_000 } })
  })
  it('the same plate twice in the file: the second row is asked', () => {
    const { rows } = checkRows([row(good), row({ ...good, plate: 'gw-2210-19' }, { key: '3.0', n: 3 })], ctx())
    expect(rows.map(r => r.what)).toEqual(['add', 'needs'])
    expect(rows[1]!.problems.plate?.message).toBe('Row 2 has this plate too')
  })
  it('saves only what is ready', () => {
    const { rows } = checkRows([row(good), row({ ...good, plate: 'GW 1-19', seats: 'x' }, { key: '3.0', n: 3 })], ctx())
    expect(savesOf(rows).map(s => s.car.plate)).toEqual(['GW 2210-19'])
  })
})

describe('one way of pricing (D528)', () => {
  it('a day price and a kilometre in one row is asked, never guessed', () => {
    expect(check({ ...good, km: '9', least: '150' }).problems.mode?.message).toMatch(/one price/)
    expect(check({ ...good, km: '9', least: '150', mode: 'per km' }).car.price).toEqual({ mode: 'km', kmPesewas: 900, leastPesewas: 15_000 })
  })
  it('by distance needs its least, on a meter its start', () => {
    const { inside: _, ...none } = good
    expect(check({ ...none, km: '9' }).problems).toEqual({ least: { message: 'An amount in cedis' } })
    expect(check({ ...none, km: '9', start: '20' }).car.price).toEqual({ mode: 'meter', startPesewas: 2000, kmPesewas: 900 })
    expect(check(none)).toMatchObject({ what: 'add', car: { price: null } })
  })
  it('an optional driver says what they add', () => {
    expect(check({ ...good, driver: 'Optional' }).problems).toEqual({ driverAdds: { message: 'What a driver adds a day' } })
    expect(check({ ...good, driver: 'Self drive' }).car.price).toMatchObject({ driver: 'never', driverPesewas: null })
  })
})

describe('a second upload, by number plate', () => {
  const cars = [hiace]
  it('what is the same changes nothing, however it is written', () => {
    expect(check({ plate: 'gt5512 20', colour: 'white', seats: '14', inside: '1,500', outside: '2200' }, { cars })).toMatchObject({ what: 'same', changed: [], car: { plate: 'GT 5512-20' } })
  })
  it('says what changes, old and new; an empty cell changes nothing', () => {
    const r = check({ plate: 'GT 5512-20', colour: 'Grey', inside: '1800' }, { cars })
    expect(r.what).toBe('change')
    expect(r.changed).toEqual([{ field: 'colour', before: 'White', after: 'Grey' }, { field: 'mode', before: expect.stringContaining('GH₵1,500'), after: expect.stringContaining('GH₵1,800') }])
    expect(r.car.price).toMatchObject({ insidePesewas: 180_000, outsidePesewas: 220_000 })
    expect(changesSold(r)).toBe(true)
    expect(savesOf([r])).toEqual([{ key: '2.0', id: 'h1', seenAt: hiace.seenAt, car: r.car }])
  })
  it('a cell its owner empties is asked for, where one the file leaves empty is not', () => {
    const typed = checkRows([row({ colour: '', seats: '' }, { sameAs: 'h1' })], ctx({ cars })).rows[0]!
    expect(typed.problems).toEqual({ colour: { message: 'Say its colour' }, seats: { message: 'How many guests?' } })
  })
  it('a car not in the file is left as it is, and named', () => {
    expect(checkRows([row(good)], ctx({ cars })).left.map(c => c.id)).toEqual(['h1'])
  })
  it('the same car with a new plate is asked about, never added twice by itself', () => {
    const theirs = { ...good, year: '2019', plate: 'GR 3350-AD' }
    const r = check(theirs, { cars })
    expect([r.what, r.maybe?.map(c => c.id)]).toEqual(['needs', ['h1']])
    const same = checkRows([row(theirs, { sameAs: 'h1' })], ctx({ cars }))
    expect(same.rows[0]).toMatchObject({ what: 'change', is: { id: 'h1' }, changed: expect.arrayContaining([{ field: 'plate', before: 'GT 5512-20', after: 'GR 3350-AD' }]) })
    expect(same.left).toEqual([])
    expect(checkRows([row(theirs, { sameAs: null })], ctx({ cars })).rows[0]!.what).toBe('add')
  })
  it('what was saved from this file a moment ago is still in it: not asked about, not left out, and not changed by another row', () => {
    const x = ctx({ cars, saved: ['GT 5512-20'] })
    const { rows, left } = checkRows([row({ ...good, year: '2019', plate: 'GR 3350-AD' }), row({ ...good, plate: 'GT 5512-20' }, { key: '3.0', n: 3 })], x)
    expect([rows[0]!.what, left]).toEqual(['add', []])
    expect(rows[1]).toMatchObject({ what: 'needs', problems: { plate: { message: 'A row you have saved has this plate' } } })
  })
  it('another car with a plate that is on the list is refused in its cell', () => {
    expect(checkRows([row({ ...good, plate: 'GT 5512-20' }, { sameAs: null })], ctx({ cars })).rows[0]!.problems.plate?.message).toBe('Another of your cars has this plate')
  })
  it('isn\'t asked when the old plate is in the file too', () => {
    const { rows } = checkRows([row({ plate: 'GT 5512-20' }), row({ ...good, year: '2019', plate: 'GR 3350-AD' }, { key: '3.0', n: 3 })], ctx({ cars }))
    expect(rows.map(r => r.what)).toEqual(['same', 'add'])
  })
})

describe('rows pasted into the sheet on the page', () => {
  it('fill from the cell they are pasted at, in the page\'s own order, and make the rows they need', () => {
    const rows = pasteAt([{ type: 'car', seats: '4' }, {}], 1, 0, [['Van', '14', 'Toyota', 'Hiace', '2018', 'White', 'GT 1-20', 'y'], ['Saloon', '4', 'Kia']], types)
    expect(rows).toEqual([{ type: 'car', seats: '4' }, { type: 'minibus', seats: '14', make: 'Toyota', model: 'Hiace', year: '2018', colour: 'White', plate: 'GT 1-20', airCon: 'Yes' }, { type: 'car', seats: '4', make: 'Kia' }])
  })
  it('one column pasted into one column touches nothing else, and nothing falls off the right', () => {
    expect(pasteAt([{ make: 'Kia' }], 0, 9, [['1', '2', '3']], types)).toEqual([{ make: 'Kia', childSeats: '1' }])
  })
})

describe('what the fresh reviews found (#1119): never silently wrong, never stuck', () => {
  it.each([['Weekly rate', 'leave'], ['Half day rate', 'leave'], ['Full day rate', 'inside'], ['Daily rate (USD)', 'leave'], ['Load capacity (tons)', 'leave'], ['Engine capacity', 'leave'], ['Registration date', 'leave'], ['Year of registration', 'leave'], ['Driver number', 'leave'], ['Driver\'s No.', 'leave'], ['Car seats', 'seats'], ['Price with driver', 'inside'], ['Self drive rate', 'inside'], ['Driver fee', 'driverAdds'], ['Minimum days', 'leave'], ['Minimum charge', 'least']])('%s → %s', (heading, field) => {
    expect(matchColumns([heading])).toEqual([field])
  })
  it.each([['GHC 700', 70_000], ['GH¢700', 70_000], ['₵700', 70_000], ['700/day', 70_000], ['700 per day', 70_000], ['700/-', 70_000], ['700 cedis', 70_000], ['1,500.00', 150_000], ['12,500', 1_250_000]])('the price %s is read', (typed, pesewas) => {
    expect(check({ ...good, inside: typed }).car.price).toMatchObject({ insidePesewas: pesewas })
  })
  it.each(['700,00', '1500,00', '1,50', '1.2k', '700-800'])('the price %s is asked about, never guessed', (typed) => {
    expect(check({ ...good, inside: typed }).problems.inside?.message).toBe('An amount in cedis')
  })
  const head = matchColumns(['Type', 'Seats', 'Make', 'Model', 'Plate', 'Qty'])
  const cars = (...rows: string[][]) => carsIn([['h'], ...rows], 0, head)
  it('a plate with a stroke in it is one plate, asked about if it isn\'t one', () => {
    expect(cars(['Van', '14', 'Toyota', 'Hiace', 'GT 5512/20', '']).cars.map(c => c.cells.plate)).toEqual(['GT 5512/20'])
    expect(check({ ...good, plate: 'GT 5512/20' }).problems.plate).toBeTruthy()
    expect(cars(['Van', '14', 'Toyota', 'Hiace', 'GT 1-20 / GT 2-20', '']).cars).toHaveLength(2)
  })
  it.each([['3 cars', 3], ['3.0', 3], ['x3', 3], ['Three', 3], ['3 units', 3], ['1', 1]])('How many "%s" is %i', (many, n) => {
    expect(cars(['Van', '14', 'Toyota', 'Hiace', 'GT 1-20', many]).cars).toHaveLength(n)
  })
  it.each(['a few', '0', '60'])('How many "%s" is asked about', (many) => {
    const [only, ...more] = cars(['Van', '14', 'Toyota', 'Hiace', 'GT 1-20', many]).cars
    expect(more).toEqual([])
    expect(checkRows([only!], ctx()).rows[0]!.problems.many?.message).toMatch(/How many/)
  })
  it('the number put right makes the cars', () => {
    expect(severalOf(row({ make: 'Kia', plate: 'GT 1-20', many: 'a few' }), 3).map(r => [r.key, r.cells.plate, r.cells.many])).toEqual([['2.0', 'GT 1-20', undefined], ['2.0+1', '', undefined], ['2.0+2', '', undefined]])
  })
  it('a total is never cars, whatever it adds up', () => {
    expect(cars(['', '', 'TOTAL', '', '', '5'], ['Total', '212', '', '', '', '20'], ['SALOON CARS'], ['', '212', '', '', '', '20'])).toEqual({ cars: [], passed: [2, 3, 4, 5] })
  })
  it('a file with no headings keeps its first car', () => {
    const c = [['Van', '14', 'Toyota', 'Hiace', 'GT 1-20'], ['Van', '14', 'Toyota', 'Hiace', 'GT 2-20']]
    expect(carsIn(c, headingRow(c), ['type', 'seats', 'make', 'model', 'plate']).cars.map(x => [x.n, x.cells.plate])).toEqual([[1, 'GT 1-20'], [2, 'GT 2-20']])
  })
  it.each([['Driver not included', 'never'], ['Not included', 'never'], ['Without', 'never'], ['Self drive', 'never'], ['With driver', 'always'], ['Included', 'always']])('the driver "%s" is %s', (typed, driver) => {
    expect(check({ ...good, driver: typed }).car.price).toMatchObject({ driver })
  })
  it('with one or without is optional, and asks what one adds', () => {
    expect(check({ ...good, driver: 'Self drive or with driver' }).problems.driverAdds).toBeTruthy()
  })
  it('a file that doesn\'t say is what they answered for all of it', () => {
    expect(check(good, { driver: 'never' }).car.price).toMatchObject({ driver: 'never' })
    expect(check({ plate: 'GT 5512-20', inside: '1600' }, { cars: [hiace], driver: 'never' }).car.price, 'a car that is there keeps its own').toMatchObject({ driver: 'always' })
  })
  it('a day price beside a least charge is by the day', () => {
    expect(check({ ...good, least: '200' }).car.price).toMatchObject({ mode: 'day', insidePesewas: 150_000 })
  })
  it('the area they chose for the file counts for a car that is there', () => {
    const kumasi = { ...hiace, price: { ...day, area: 'Kumasi' } as VehiclePrice }
    expect(check({ plate: 'GT 5512-20', inside: '1500' }, { cars: [kumasi], area: 'Accra', areaSaid: true }).car.price).toMatchObject({ area: 'Accra' })
    expect(check({ plate: 'GT 5512-20', colour: 'Red' }, { cars: [kumasi], area: 'Accra', areaSaid: true }).car.price).toMatchObject({ area: 'Kumasi' })
  })
  it('two alike with new plates: offered by colour first, and every one of them', () => {
    const blue = { ...hiace, id: 'h2', plate: 'GT 2-20', colour: 'Blue' }
    const r = check({ ...good, year: '2019', colour: 'Blue', plate: 'GR 3350-AD' }, { cars: [hiace, blue] })
    expect(r.maybe?.map(c => c.id)).toEqual(['h2', 'h1'])
  })
  it('a car older than the limit can still change its colour, and our own sheet still reads back the same', () => {
    const old = { ...hiace, year: 1990 }
    expect(check({ plate: 'GT 5512-20', colour: 'Red' }, { cars: [old] })).toMatchObject({ what: 'change', problems: {} })
    expect(check({ plate: 'GT 5512-20', year: '1990' }, { cars: [old] }).what).toBe('same')
    expect(check({ plate: 'GT 5512-20', year: '1991' }, { cars: [old] }).problems.year).toBeTruthy()
  })
  it('a pasted word that isn\'t ours is kept to be put right, and "Dual AC" is a yes', () => {
    expect(pasteAt([], 0, 7, [['Dual AC'], ['sometimes']], types)).toEqual([{ airCon: 'Yes' }, { airCon: 'sometimes' }])
    expect(pasteAt([], 0, 0, [['Tricycle']], types)).toEqual([{ type: 'Tricycle' }])
  })
  it('a heading in quotes with a new line in it doesn\'t hide the commas', () => {
    expect(readDelimited('"Type of\nvehicle",Seats\nVan,14')).toEqual([['Type of\nvehicle', 'Seats'], ['Van', '14']])
  })
})

describe('our own sheet', () => {
  const back = (rows: string[][], cars: ListedCar[] = []) => {
    const cells = [OUR_COLUMNS.map(c => c.heading), ...rows]
    const cars2 = carsIn(cells, 0, matchColumns(cells[0]!)).cars
    return checkRows(cars2, ctx({ cars })).rows
  }
  it('a list downloaded and sent back changes nothing, each way of pricing', () => {
    const cars: ListedCar[] = [hiace, { ...hiace, id: 'h2', plate: 'GT 2-20', price: { mode: 'km', kmPesewas: 950, leastPesewas: 15_000 } }, { ...hiace, id: 'h3', plate: 'GT 3-20', price: { mode: 'meter', startPesewas: 2000, kmPesewas: 1400 } }, { ...hiace, id: 'h4', plate: 'GT 4-20', price: { ...day, outsidePesewas: null, driver: 'optional', driverPesewas: 20_000 } as VehiclePrice }, { ...hiace, id: 'h5', plate: 'GT 5-20', price: null }, { ...hiace, id: 'h6', plate: 'GT 6-20', price: { ...day, driver: 'never', driverPesewas: null } as VehiclePrice }]
    expect(back(cars.map(c => rowFor(c, types)), cars).map(r => r.what)).toEqual(Array.from({ length: 6 }, () => 'same'))
  })
  it('an hour\'s waiting has no column, and stays with its car (#1121)', () => {
    const waits: ListedCar = { ...hiace, price: { mode: 'km', kmPesewas: 950, leastPesewas: 15_000, waitPesewas: 4000 } }
    expect(back([rowFor(waits, types)], [waits]).map(r => r.what)).toEqual(['same'])
    const at = OUR_COLUMNS.findIndex(c => c.field === 'km')
    const dearer = rowFor(waits, types).map((v, i) => i === at ? '10' : v)
    expect(back([dearer], [waits])[0]!.car.price).toEqual({ mode: 'km', kmPesewas: 1000, leastPesewas: 15_000, waitPesewas: 4000 })
  })
  it('its two examples add nothing', () => {
    expect(exampleRows(types, 'Accra')).toHaveLength(2)
    expect(back(exampleRows(types, 'Accra'))).toEqual([])
  })
})

describe('a file is data (D529)', () => {
  const limits = { rows: 300, mb: 2 }
  const file = (name: string, bytes: Uint8Array) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer })
  const xlsx = (sheet: string, extra: Record<string, string> = {}) => zipSync(Object.fromEntries(Object.entries({
    'xl/workbook.xml': '<workbook xmlns:r="x"><sheets><sheet name="Cars" sheetId="1" r:id="rId7"/><sheet name="Old" sheetId="2" r:id="rId8"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId8" Target="worksheets/sheet2.xml"/><Relationship Id="rId7" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`, ...extra
  }).map(([k, v]) => [k, strToU8(v)])))
  it('our own writer reads back, letters and all', async () => {
    const rows = [['Type', 'Seats', 'Make'], ['Minibus & co <1>', '14', 'Citroën "C3"'], ['', '4']]
    expect(await readSheetFile(file('a.xlsx', writeSheetFile(rows)), limits)).toEqual({ cells: rows, more: false })
  })
  it('reads values, never a formula: what it last showed is all there is', async () => {
    const bytes = xlsx('<row r="1"><c r="A1" t="inlineStr"><is><t>Seats</t></is></c></row><row r="3"><c r="B3"><f>HYPERLINK("http://x.com","14")</f><v>14</v></c><c r="D3" t="str"><f>A1&amp;"x"</f><v>Seatsx</v></c><c r="E3" t="e"><v>#REF!</v></c><c r="F3" t="b"><v>1</v></c></row>')
    expect((await readSheetFile(file('a.xlsx', bytes), limits)).cells).toEqual([['Seats'], [], ['', '14', '', 'Seatsx', '', 'Yes']])
  })
  it('shared words, some in several styles', async () => {
    const bytes = xlsx('<row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1" t="s"><v>0</v></c></row>', { 'xl/sharedStrings.xml': '<sst><si><t>GT 5512&#8211;20</t></si><si><r><t xml:space="preserve">Toyota </t></r><r><t>Hiace</t></r><rPh><t>no</t></rPh></si></sst>' })
    expect((await readSheetFile(file('a.xlsx', bytes), limits)).cells).toEqual([['Toyota Hiace', 'GT 5512–20']])
  })
  it('an entity the file declares is never filled in', async () => {
    const bytes = xlsx('<row r="1"><c r="A1" t="inlineStr"><is><t>&lol;</t></is></c></row>')
    expect((await readSheetFile(file('a.xlsx', bytes), limits)).cells).toEqual([['&lol;']])
  })
  it.each([
    ['too big', file('a.csv', new Uint8Array(3 * 1024 * 1024)), /over 2 MB/],
    ['an old Excel file', file('a.xls', new Uint8Array([0xD0, 0xCF, 0x11, 0xE0, 1, 2])), /\.xlsx or \.csv/],
    ['a picture', file('a.png', new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0, 1])), /\.xlsx or \.csv/],
    ['a zip that isn\'t a sheet', file('a.xlsx', zipSync({ 'hello.txt': strToU8('hi') })), /couldn't read/],
    ['empty', file('a.csv', new Uint8Array()), /nothing in it/]
  ])('%s is refused in words', async (_, f, words) => {
    await expect(readSheetFile(f, limits)).rejects.toThrow(words)
  })
  it('a fleet list as an office keeps one: a title, a formula in every row, links, a total and another sheet behind it', async () => {
    const b = new Uint8Array(readFileSync('tests/fixtures/cars-from-an-owner.xlsx'))
    const { cells } = await readSheetFile(file('our cars 2027.xlsx', b), limits)
    const h = headingRow(cells)
    const { cars, passed } = carsIn(cells, h, matchColumns(cells[h]!))
    expect([h, cars.length, passed]).toEqual([3, 20, [24]])
    const { rows } = checkRows(cars, ctx())
    expect(rows.filter(r => r.what === 'needs').map(r => [r.row.n, ...Object.keys(r.problems)])).toEqual([[8, 'seats'], [11, 'year'], [15, 'plate'], [15, 'plate'], [20, 'outside']])
    expect(savesOf(rows)).toHaveLength(15)
    expect(JSON.stringify(rows)).not.toMatch(/024 000|example\.com|ROW\(|not this one/)
  })
  it('a small file that unpacks into a huge one is refused, not unpacked', async () => {
    const bytes = zipSync({ 'xl/workbook.xml': strToU8('<sheets/>'), 'xl/worksheets/sheet1.xml': new Uint8Array(60 * 1024 * 1024) })
    expect(bytes.length).toBeLessThan(100_000)
    await expect(readSheetFile(file('a.xlsx', bytes), limits)).rejects.toThrow(/too much in it/)
  })
  it('rows with nothing in them aren\'t rows: a sheet with borders down to a thousand has twenty cars', async () => {
    const r = await readSheetFile(file('a.xlsx', xlsx(Array.from({ length: 1000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" s="1"${i < 21 || i === 900 ? ' t="inlineStr"><is><t>Van</t></is></c>' : '/>'}</row>`).join(''))), limits)
    expect([r.more, r.cells.filter(x => x.length).length]).toEqual([false, 22])
  })
  it('a photo over the limit is the wrong file, not one to make smaller', async () => {
    await expect(readSheetFile({ name: 'IMG_1.jpg', size: 9e6, arrayBuffer: async () => new ArrayBuffer(0) }, limits)).rejects.toThrow(/Choose an/)
    await expect(readSheetFile({ name: 'cars.csv', size: 9e6, arrayBuffer: async () => new ArrayBuffer(0) }, limits)).rejects.toThrow(/over 2 MB/)
  })
  it('a broken file answers at once, however it is broken', async () => {
    const t = Date.now()
    for (const part of ['<row>', '<row r="1"', '<row r="1"><c>', '<row r="1"><c r="A1" t="inlineStr"><is><t>']) await readSheetFile(file('a.xlsx', xlsx(part.repeat(200_000))), limits).catch(() => {})
    expect(Date.now() - t).toBeLessThan(4000)
  })
  it('reads as many rows as the limit, and says there were more', async () => {
    const r = await readSheetFile(file('a.csv', strToU8(Array.from({ length: 400 }, (_, i) => `Van,${i}`).join('\n'))), limits)
    expect([r.cells.length, r.more]).toEqual([310, true])
  })
  it('a .csv saved by an older Excel keeps its letters', async () => {
    expect((await readSheetFile(file('a.csv', new Uint8Array([0x43, 0x69, 0x74, 0x72, 0x6F, 0xEB, 0x6E, 0x2C, 0x43, 0x33])), limits)).cells).toEqual([['Citroën', 'C3']])
  })
})
