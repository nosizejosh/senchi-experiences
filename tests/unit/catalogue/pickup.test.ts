/**
 * Airport pick-ups (#540, D262): the flight, the cars from people and big
 * bags, one quote line and one stop per arrival, the staff quote sharing a
 * pick-up's price between its arrivals, and the starting places by region.
 */
import { describe, expect, it } from 'vitest'
import { anotherArrival, arrivalMissing, arrivalWords, carWords, carsFor, childSeatsProblem, cleanArrival, firstArrival, normaliseFlight, withoutFlights } from '../../../layers/catalogue/shared/utils/pickup'
import { lineForStop, linesToLayout, type LineForLayout } from '../../../layers/booking/shared/utils/tripCard'
import { quoteDay, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'
import { expandArrivals, layoutDay, type LayoutStop } from '../../../layers/catalogue/shared/utils/dayLayout'
import { AIRPORT_SLUG, HOMECOMING_THEME, START_PLACES, startsAtAirport } from '../../../layers/catalogue/shared/utils/nearYou'
import { quotePrefill, quoteRows, shareAmount } from '../../../layers/booking/shared/utils/staff'
import { DAY_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'

// These days are laid out around a 90-minute drive, so their times stay round; the site's own default is held to the travel estimate in trip-place.test.ts (D470)
DAY_DEFAULTS.driveMinutes = 90

const FRI = '2027-03-12'
const pickup: QuoteStop = { product: 'kotoka-pickup', label: 'Kotoka arrivals to Senchi', priceBasis: 'car', guestPricePesewas: 140800, minGuests: 1, maxGuests: 4, bookingMode: 'instant', rules: [], exceptions: [], kind: 'transfer' }

describe('flight numbers', () => {
  it('reads a flight however it is typed', () => {
    expect(normaliseFlight('kl589')).toBe('KL 589')
    expect(normaliseFlight(' KL  589 ')).toBe('KL 589')
    expect(normaliseFlight('ba 81')).toBe('BA 81')
    expect(normaliseFlight('5Z 102')).toBe('5Z 102')
    expect(normaliseFlight('ET920')).toBe('ET 920')
  })
  it('refuses what is not a flight', () => {
    expect(normaliseFlight('')).toBeNull()
    expect(normaliseFlight('12 345')).toBeNull()
    expect(normaliseFlight('KLM')).toBeNull()
    expect(normaliseFlight('KL 58901')).toBeNull()
    expect(normaliseFlight(589)).toBeNull()
  })
})

describe('cars for an arrival', () => {
  it('takes the larger of seats and big bags, rounded up', () => {
    expect(carsFor({ people: 3, bags: 4 }, 4, null)).toBe(1)
    expect(carsFor({ people: 5, bags: 2 }, 4, null)).toBe(2)
    expect(carsFor({ people: 2, bags: 9 }, 4, null)).toBe(3)
    expect(carsFor({ people: 2, bags: 9 }, 4, 6)).toBe(2)
    expect(carsFor({ people: 1, bags: 0 }, 4, null)).toBe(1)
  })
  it('says what the cars are for', () => {
    expect(carWords(1, { people: 3, bags: 4 }, 4, null)).toBe('A car for up to 4 and 4 big bags')
    expect(carWords(2, { people: 6, bags: 9 }, 4, null)).toBe('2 cars for 6 people and 9 big bags')
    expect(carWords(1, { people: 1, bags: 1 }, 4, 1)).toBe('A car for up to 4 and 1 big bag')
  })
  it('refuses more children\'s seats than the partner has', () => {
    expect(childSeatsProblem(2, null)).toBeNull()
    expect(childSeatsProblem(1, 1)).toBeNull()
    expect(childSeatsProblem(1, 0)).toBe('This pick-up has no children\'s seats. For one, use Ask a person at the top.')
    expect(childSeatsProblem(3, 2)).toBe('This pick-up has 2 children\'s seats. For more, use Ask a person at the top.')
  })
})

describe('an arrival', () => {
  it('starts with the whole group and a big bag each, then one more person', () => {
    expect(firstArrival(3)).toEqual({ flight: '', at: '', people: 3, childSeats: 0, bags: 3 })
    expect(anotherArrival(1)).toEqual({ flight: '', at: '', day: 1, people: 1, childSeats: 0, bags: 1 })
  })
  it('is kept to what makes sense from the phone', () => {
    expect(cleanArrival({ flight: 'kl589', at: '16:20', people: 3, childSeats: 5, bags: 4, day: 9 }, { guests: 4, nights: 2 })).toEqual({ flight: 'KL 589', at: '16:20', people: 3, childSeats: 3, bags: 4 })
    expect(cleanArrival({ flight: 'nope', at: '25:00', people: 2, day: 1 }, { guests: 4, nights: 2 })).toEqual({ flight: '', at: '', day: 1, people: 2, childSeats: 0, bags: 0 })
    expect(cleanArrival({ people: 9 }, { guests: 4, nights: 0 })).toBeNull()
    expect(cleanArrival('x', { guests: 4, nights: 0 })).toBeNull()
  })
  it('says what is missing to book', () => {
    expect(arrivalMissing({ flight: '', at: '' })).toBe('Add the flight number and when it lands')
    expect(arrivalMissing({ flight: 'KL 589', at: '' })).toBe('Add when it lands')
    expect(arrivalMissing({ flight: '', at: '16:20' })).toBe('Add the flight number')
    expect(arrivalMissing({ flight: 'KL 589', at: '16:20' })).toBeNull()
  })
  it('reads as one line on a booking', () => {
    expect(arrivalWords({ flight: 'KL 589', at: '16:20', people: 3, childSeats: 1, bags: 4 })).toBe('Flight KL 589, lands 16:20 · 3 people, 1 children\'s seat, 4 big bags')
    expect(arrivalWords({ flight: '', at: '', people: 1, childSeats: 0, bags: 1 })).toBe('Flight to add · 1 person, 1 big bag')
    // Once the guest is forgotten, the flight number has gone
    expect(arrivalWords({ at: '16:20', people: 2, childSeats: 0, bags: 2 })).toBe('A flight, lands 16:20 · 2 people, 2 big bags')
  })
})

describe('the quote engine with arrivals', () => {
  it('prices one line per arrival, each for its own cars', () => {
    const q = quoteDay([{ ...pickup, arrivals: [{ people: 3, childSeats: 1, bags: 4 }, { people: 2, childSeats: 0, bags: 9 }] }], { date: FRI, guests: 5, depositPercent: 100 })
    expect(q.lines).toHaveLength(2)
    expect(q.lines[0]).toMatchObject({ product: 'kotoka-pickup', arrival: 0, units: 1, unitLabel: '1 car', amountPesewas: 140800, note: 'A car for up to 4 and 4 big bags', day: 0, date: FRI })
    expect(q.lines[1]).toMatchObject({ arrival: 1, units: 3, unitLabel: '3 cars', amountPesewas: 422400, note: '3 cars for 2 people and 9 big bags' })
    expect(q.totalPesewas).toBe(563200)
  })
  it('puts a later arrival on its own day, and uses the product\'s big bags a car', () => {
    const q = quoteDay([{ ...pickup, bagsPerCar: 6, arrivals: [{ people: 2, childSeats: 0, bags: 9 }, { people: 1, childSeats: 0, bags: 1, day: 1 }] }], { date: FRI, guests: 3, nights: 2, depositPercent: 100 })
    expect(q.lines.map(l => [l.units, l.day, l.date])).toEqual([[2, 0, FRI], [1, 1, '2027-03-13']])
  })
  it('prices a car stop without arrivals for the whole group, as before', () => {
    expect(quoteDay([pickup], { date: FRI, guests: 6, depositPercent: 100 }).lines).toMatchObject([{ units: 2, amountPesewas: 281600 }])
    expect(quoteDay([pickup], { date: FRI, guests: 6, depositPercent: 100 }).lines[0]!.arrival).toBeUndefined()
  })
})

describe('the day with a pick-up', () => {
  const pick: LayoutStop = { product: 'kotoka-pickup', label: 'Kotoka arrivals to Senchi', kind: 'transfer', durationMinutes: null }
  const flat: LayoutStop = { product: 'senchi-f2', label: 'Check in at F2', kind: 'stay_night', durationMinutes: null, place: { lat: 6.2546, lng: 0.0839 } }
  const lunch: LayoutStop = { product: 'riverside-lunch', label: 'Riverside lunch', kind: 'meal', durationMinutes: 75, place: { lat: 6.2546, lng: 0.0839 } }
  it('opens the first day with the arrival, then the drive from the airport, then the stay', () => {
    const d = layoutDay([flat, { ...pick, arrivals: [{ at: '16:20' }] }], { nights: 1 })
    expect(d.slice(0, 3)).toEqual([
      { type: 'stop', product: 'kotoka-pickup', label: 'Kotoka arrivals to Senchi', kind: 'transfer', start: '16:20', end: null, day: 0, arrival: 0 },
      { type: 'travel', label: 'About 1 h 50 by road from the airport', start: '17:05', minutes: 110 },
      { type: 'stop', product: 'senchi-f2', label: 'Check in at F2', kind: 'stay_night', start: '19:10', end: null, day: 0 }
    ])
  })
  it('puts two arrivals first, earliest first, each with its own car', () => {
    const d = layoutDay([lunch, { ...pick, arrivals: [{ at: '11:40' }, { at: '07:05' }] }])
    expect(d.filter(i => i.type === 'stop').map(i => i.type === 'stop' ? [i.start, i.arrival ?? null] : null)).toEqual([['07:05', 1], ['11:40', 0], ['14:30', null]])
    expect(d.slice(0, 4).map(i => i.type === 'travel' ? `drive ${i.start}` : i.type === 'stop' ? `lands ${i.start}` : i.type)).toEqual(['lands 07:05', 'drive 07:50', 'lands 11:40', 'drive 12:25'])
    expect(d[3]).toMatchObject({ type: 'travel', minutes: 110 })
  })
  it('keeps an arrival with no time yet after the timed ones, at the time before it', () => {
    const d = layoutDay([{ ...pick, arrivals: [{ at: '16:20' }, { at: '' }] }])
    expect(d.filter(i => i.type === 'stop').map(i => i.type === 'stop' ? [i.start, i.arrival] : null)).toEqual([['16:20', 0], ['16:20', 1]])
    expect(d.slice(0, 3).map(i => i.type === 'travel' ? `drive ${i.start}` : i.type === 'stop' ? `lands ${i.start}` : i.type)).toEqual(['lands 16:20', 'drive 17:05', 'lands 16:20'])
    expect(d.filter(i => i.type === 'travel')).toHaveLength(1)
    expect(layoutDay([{ ...pick, arrivals: [{ at: '' }, { at: '07:05' }] }]).filter(i => i.type === 'stop').map(i => i.type === 'stop' ? [i.start, i.arrival] : null)).toEqual([['07:05', 1], ['07:05', 0]])
  })
  it('waits the partner\'s own minutes after landing', () => {
    const d = layoutDay([{ ...pick, waitMinutes: 70, arrivals: [{ at: '16:20' }] }])
    expect(d[1]).toMatchObject({ type: 'travel', start: '17:30', minutes: 90 })
  })
  it('lays out an arrival with no time yet at midday, and the drive as about 90 minutes with no place to go to', () => {
    const d = layoutDay([{ ...pick, arrivals: [{ at: '' }] }])
    expect(d[0]).toMatchObject({ type: 'stop', start: '12:00', arrival: 0 })
    expect(d[1]).toMatchObject({ type: 'travel', label: 'About 1 h 30 by road from the airport', minutes: 90 })
  })
  it('puts a later day\'s arrival at its landing time on that day', () => {
    const d = layoutDay([flat, { ...pick, arrivals: [{ at: '16:20' }, { at: '10:15', day: 1 }] }], { nights: 2 })
    const late = d.find(i => i.type === 'stop' && i.arrival === 1)
    expect(late).toMatchObject({ start: '10:15', day: 1 })
  })
  it('expands each arrival into its own stop', () => {
    expect(expandArrivals([{ ...pick, arrivals: [{ at: '16:20' }, { at: '', day: 2 }] }]).map(s => [s.arrival, s.at, s.day])).toEqual([[0, '16:20', undefined], [1, undefined, 2]])
  })
})

describe('a staff quote for a pick-up with several arrivals', () => {
  const lines = [
    { product: 'kotoka-pickup', label: 'Kotoka arrivals', units: 1, unitPricePesewas: 140800, amountPesewas: null },
    { product: 'kotoka-pickup', label: 'Kotoka arrivals', units: 2, unitPricePesewas: 140800, amountPesewas: null },
    { product: 'cruise', label: 'Island cruise', units: 4, unitPricePesewas: 35200, amountPesewas: null }
  ]
  it('prices the pick-up as one row, its arrivals added up', () => {
    expect(quotePrefill(lines)).toEqual({ 'kotoka-pickup': 422400, 'cruise': 140800 })
    expect(quoteRows(lines).map(r => [r.product, r.units, r.arrivals])).toEqual([['kotoka-pickup', 3, 2], ['cruise', 4, 1]])
  })
  it('shares the amount between the arrivals by their cars, to the pesewa', () => {
    expect(shareAmount(400000, [1, 2])).toEqual([133334, 266666])
    expect(shareAmount(100001, [null, 3])).toEqual([50001, 50000])
    expect(shareAmount(5, [1, 1, 1])).toEqual([2, 2, 1])
    expect(shareAmount(90000, [2])).toEqual([90000])
    for (const [a, u] of [[999_999, [1, 3, 2]], [7, [5, 5]], [0, [1, 2]]] as const) expect(shareAmount(a, [...u]).reduce((n, x) => n + x, 0)).toBe(a)
  })
})

describe('starting places by region', () => {
  it('names a region for every place', () => {
    expect(START_PLACES.map(p => [p.slug, p.region])).toEqual([['accra', 'Greater Accra'], ['tema', 'Greater Accra'], ['kotoka-airport', 'Greater Accra'], ['kumasi', 'Ashanti'], ['koforidua', 'Eastern'], ['ho', 'Volta']])
  })
  it('starts Homecoming at Kotoka until the guest chooses a place', () => {
    expect(startsAtAirport(null, false, HOMECOMING_THEME)).toBe(true)
    expect(startsAtAirport('accra', true, HOMECOMING_THEME)).toBe(false)
    expect(startsAtAirport(null, true, HOMECOMING_THEME)).toBe(false)
    expect(startsAtAirport(AIRPORT_SLUG, true, 'romantic-weekend')).toBe(true)
    expect(startsAtAirport(null, false, 'romantic-weekend')).toBe(false)
  })
})

describe('a late landing', () => {
  const pick: LayoutStop = { product: 'kotoka-pickup', label: 'Kotoka arrivals to Senchi', kind: 'transfer', durationMinutes: null, arrivals: [{ at: '16:20' }] }
  const cruise: LayoutStop = { product: 'cruise', label: 'Cruise on the Volta', kind: 'experience', durationMinutes: 300, place: { lat: 6.2959, lng: 0.051 } }
  const dinner: LayoutStop = { product: 'riverside-dinner', label: 'Riverside dinner', kind: 'meal', durationMinutes: 75 }
  const flat: LayoutStop = { product: 'senchi-f2', label: 'F2, a flat for two', kind: 'stay_night', durationMinutes: null }
  it('says a stop pushed into the night should go on another day', () => {
    // An early flight leaves the day as it was
    expect(layoutDay([flat, { ...pick, arrivals: [{ at: '07:05' }] }, cruise], { nights: 2 }).every(i => i.type !== 'stop' || !i.clash)).toBe(true)
    const d = layoutDay([flat, pick, cruise, dinner], { nights: 2 })
    const stops = d.filter(i => i.type === 'stop').map(i => i.type === 'stop' ? [i.product, i.start, i.clash ?? null] : null)
    expect(stops).toEqual([
      ['kotoka-pickup', '16:20', null],
      ['cruise', '19:30', 'Your flight lands at 16:20, so this would run from 19:30 to 00:30. Put it on another day, or pick an earlier flight.'],
      ['riverside-dinner', '01:00', 'Your flight lands at 16:20, so this would run from 01:00 to 02:15. Put it on another day, or pick an earlier flight.'],
      ['senchi-f2', '02:30', null]
    ])
  })
  it('says nothing until the guest gives the landing time', () => {
    expect(layoutDay([flat, { ...pick, arrivals: [{ at: '' }] }, cruise, dinner], { nights: 2 }).every(i => i.type !== 'stop' || !i.clash)).toBe(true)
  })
  it('says a lunch pushed to the evening is too late', () => {
    const lunch: LayoutStop = { product: 'riverside-lunch', label: 'Riverside lunch', kind: 'meal', durationMinutes: 75 }
    const d = layoutDay([{ ...pick, arrivals: [{ at: '13:30' }] }, lunch])
    expect(d.find(i => i.type === 'stop' && i.product === 'riverside-lunch')).toMatchObject({ start: '16:00', clash: 'Your flight lands at 13:30, so lunch would be at 16:00. Take it out, or pick an earlier flight.' })
    // Lunch is served until its last start, 15:30
    expect(layoutDay([{ ...pick, arrivals: [{ at: '12:40' }] }, lunch]).find(i => i.type === 'stop' && i.product === 'riverside-lunch')).toMatchObject({ start: '15:30', clash: null })
  })
  it('on a day out, says to take it out', () => {
    const d = layoutDay([pick, cruise, dinner])
    expect(d.find(i => i.type === 'stop' && i.product === 'riverside-dinner')).toMatchObject({ clash: 'Your flight lands at 16:20, so this would run from 01:00 to 02:15. Take it out, or pick an earlier flight.' })
  })
})

describe('a booked day with a pick-up (the trip card and the live day)', () => {
  const line = (x: Partial<LineForLayout> & { slug: string }): LineForLayout => ({ label: x.slug, day: 0, startTime: null, kind: null, durationMinutes: null, ...x })
  const lines = [
    line({ slug: 'kotoka-pickup', label: 'Kotoka arrivals to Senchi', kind: 'transfer', startTime: '16:20', arrival: { at: '16:20' } }),
    line({ slug: 'kotoka-pickup', label: 'Kotoka arrivals to Senchi', kind: 'transfer', startTime: '07:05', arrival: { at: '07:05' } }),
    line({ slug: 'riverside-lunch', label: 'Riverside lunch', kind: 'meal', durationMinutes: 75 })
  ]
  it('puts the arrivals back together on one stop, as the plan had them', () => {
    expect(linesToLayout(lines)).toEqual([
      { product: 'kotoka-pickup', label: 'Kotoka arrivals to Senchi', kind: 'transfer', durationMinutes: null, day: 0, place: null, waitMinutes: null, arrivals: [{ at: '16:20', day: 0 }, { at: '07:05', day: 0 }] },
      { product: 'riverside-lunch', label: 'Riverside lunch', kind: 'meal', durationMinutes: 75, day: 0, place: null }
    ])
  })
  it('ties each laid-out arrival to its own line', () => {
    const d = layoutDay(linesToLayout(lines)).filter(i => i.type === 'stop')
    const tied = d.map(i => i.type === 'stop' ? lines.indexOf(lineForStop(lines, { product: i.product, day: i.day, arrival: i.arrival })!) : null)
    // The 07:05 arrival is the booking's second line, the 16:20 its first, then the lunch
    expect(tied).toEqual([1, 0, 2])
  })
})

describe('pricing without the flights', () => {
  it('leaves the flight and landing time on the phone', () => {
    const req = { theme: 'lake-day-out', stops: ['cruise', { product: 'kotoka-pickup', arrivals: [{ flight: 'KL 589', at: '16:20', day: 1, people: 3, childSeats: 1, bags: 4 }] }] }
    expect(withoutFlights(req)).toEqual({ theme: 'lake-day-out', stops: ['cruise', { product: 'kotoka-pickup', arrivals: [{ day: 1, people: 3, childSeats: 1, bags: 4 }] }] })
    expect(req.stops[1]).toMatchObject({ arrivals: [{ flight: 'KL 589' }] })
  })
})
