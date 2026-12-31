/**
 * The flight home (#644, D298): when the car leaves for it, the day ending at
 * the airport, a stop that runs past the car, and a group's flights put
 * together for the organiser's planner.
 */
import { describe, expect, it } from 'vitest'
import { anotherArrival, arrivalMissing, arrivalWords, carToAirport, cleanArrival, departureProblem, firstDeparture, flightsTogether, withoutFlights, type Arrival } from '../../../layers/catalogue/shared/utils/pickup'
import { carHome, layoutDay, type LayoutStop } from '../../../layers/catalogue/shared/utils/dayLayout'
import { linesToLayout, lineForStop, tripStops, type LineForLayout } from '../../../layers/booking/shared/utils/tripCard'
import { DAY_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'

// These days are laid out around a 90-minute drive, so their times stay round; the site's own default is held to the travel estimate in trip-place.test.ts (D470)
DAY_DEFAULTS.driveMinutes = 90

const drop: LayoutStop = { product: 'to-kotoka', label: 'Senchi to Kotoka departures', kind: 'transfer', durationMinutes: null, out: true, leadMinutes: 180 }
const home = (at: string, day = 0) => ({ ...drop, arrivals: [{ at, day }] })
const cruise: LayoutStop = { product: 'cruise', label: 'Island cruise', kind: 'experience', durationMinutes: 120 }
const lunch: LayoutStop = { product: 'riverside-lunch', label: 'Riverside lunch', kind: 'meal', durationMinutes: 75 }
const flat: LayoutStop = { product: 'senchi-f2', label: 'Flat F2', kind: 'stay_night', durationMinutes: null }
const stop = (d: ReturnType<typeof layoutDay>, product: string) => d.find(i => i.type === 'stop' && i.product === product)

describe('when the car leaves', () => {
  it('leaves the airport time and the drive before the flight, to five minutes', () => {
    expect(carToAirport({ at: '21:40', day: 1 }, 180, 90)).toEqual({ day: 1, at: '17:10', minutes: 1030 })
    expect(carToAirport({ at: '21:42', day: 0 }, 180, 110)).toMatchObject({ at: '16:50' })
  })
  it('is the evening before a flight just after midnight', () => {
    expect(carToAirport({ at: '00:30', day: 2 }, 180, 90)).toEqual({ day: 1, at: '20:00', minutes: 1200 })
  })
  it('says when its car would leave outside the trip', () => {
    expect(departureProblem({ day: 1, at: '03:30' }, 0)).toMatch(/leaves at 03:30 the day after your trip ends\. Add a night/)
    expect(departureProblem({ day: -1, at: '22:00' }, 0)).toMatch(/the day before your trip starts/)
    expect(departureProblem({ day: 0, at: '20:00' }, 0)).toBeNull()
  })
  it('drives from where the day ends: the last stop with a place, the evening before for a flight after midnight', () => {
    const near = { lat: 5.65, lng: -0.17 }
    const far = { lat: 6.27, lng: 0.06 }
    const stops: LayoutStop[] = [{ ...cruise, place: far, day: 0 }, { ...flat, place: far }, { ...lunch, place: near, day: 1 }, home('00:30', 1)]
    const late = carHome(stops, { at: '00:30', day: 1 }, 180, 1)
    const noon = carHome(stops, { at: '18:00', day: 1 }, 180, 1)
    expect(late.day).toBe(0)
    expect(late.drive).toBeGreaterThan(60)
    expect(noon).toMatchObject({ day: 1 })
    expect(noon.drive).toBeLessThan(40)
  })
})

describe('the day with a flight home', () => {
  it('ends a day out at the airport, in place of the drive back to Accra', () => {
    const d = layoutDay([{ product: 'accra-transfer', label: 'Return transfer from Accra', kind: 'transfer', durationMinutes: null }, cruise, lunch, home('21:40')])
    expect(stop(d, 'to-kotoka')).toMatchObject({ start: '17:10', out: true, arrival: 0 })
    expect(d.at(-1)).toMatchObject({ type: 'end', label: 'At the airport for the 21:40 flight', at: '18:40' })
    expect(d.some(i => i.type === 'end' && /Home/.test(i.label))).toBe(false)
  })
  it('a flight just after midnight is the next morning\'s', () => {
    expect(layoutDay([cruise, home('00:30', 1)]).at(-1)).toMatchObject({ label: 'At the airport for the 00:30 flight the next morning', at: '21:30' })
  })
  it('one with no time yet follows the last stop', () => {
    const d = layoutDay([cruise, home('')])
    expect(d.at(-1)).toMatchObject({ type: 'end', label: 'At the airport' })
    const c = stop(d, 'cruise')
    expect(stop(d, 'to-kotoka')).toMatchObject({ start: c?.type === 'stop' ? c.end : null })
  })
  it('a stop still running when the car leaves says so', () => {
    const d = layoutDay([cruise, lunch, home('17:00')])
    expect(stop(d, 'riverside-lunch')).toMatchObject({ clash: 'The car to the airport leaves at 12:30 for the 17:00 flight. Move this earlier, or take it out.' })
    expect(stop(d, 'cruise')).toMatchObject({ clash: null })
    // There when the car is, not when the stop that ran over ends
    expect(d.at(-1)).toMatchObject({ at: '14:00' })
  })
  it('gives no time to a flight that doesn\'t fit the trip', () => {
    const d = layoutDay([cruise, home('21:40', 1)])
    expect(d.at(-1)).toMatchObject({ label: 'At the airport' })
    expect(d.some(i => i.type === 'stop' && i.clash)).toBe(false)
  })
  it('ends one night at the airport, after check-out and free time', () => {
    const d = layoutDay([flat, home('21:40', 1)], { nights: 1 })
    expect(d.slice(-5)).toMatchObject([{ type: 'travel', label: 'Check out' }, { type: 'gap', start: '11:00', day: 1 }, { type: 'stop', start: '17:10', day: 1 }, { type: 'travel' }, { type: 'end', at: '18:40' }])
  })
  it('someone flying earlier leaves on their own day, and the trip goes on', () => {
    const d = layoutDay([flat, cruise, { ...drop, arrivals: [{ at: '21:40', day: 1 }, { at: '20:00', day: 2 }] }], { nights: 2 })
    expect(d.filter(i => i.type === 'stop' && i.product === 'to-kotoka')).toMatchObject([{ day: 1, arrival: 0, start: '17:10' }, { day: 2, arrival: 1, start: '15:30' }])
    expect(d.filter(i => i.type === 'end')).toHaveLength(1)
  })
  it('without a drop-off, every day is as it was', () => {
    const d = layoutDay([{ product: 'accra-transfer', label: 'Return transfer from Accra', kind: 'transfer', durationMinutes: null }, cruise, lunch])
    expect(d.at(-1)).toMatchObject({ label: 'Home in Accra', at: '18:30' })
  })
})

describe('a booked flight home', () => {
  const line = (x: Partial<LineForLayout> & { slug: string }): LineForLayout => ({ label: x.slug, day: 0, startTime: null, kind: null, durationMinutes: null, ...x })
  const lines = [line({ slug: 'cruise', kind: 'experience', durationMinutes: 120 }), line({ slug: 'to-kotoka', kind: 'transfer', startTime: '20:05', arrival: { at: '00:30', out: true, nextDay: true } })]
  it('keeps the time its car was booked for, whatever the rules are now', () => {
    const d = layoutDay(linesToLayout(lines), { airportLead: 60 })
    expect(stop(d, 'to-kotoka')).toMatchObject({ start: '20:05', day: 0 })
    expect(d.at(-1)).toMatchObject({ label: 'At the airport for the 00:30 flight the next morning' })
    const s = tripStops(d, '2027-03-12', {}).find(x => x.product === 'to-kotoka')!
    expect(lineForStop(lines, s)).toBe(lines[1])
  })
})

describe('a drop-off booked with no flight (an assistant\'s, or a staff quote\'s)', () => {
  it('follows the day\'s last stop, and finds its line', () => {
    const lines: LineForLayout[] = [
      { slug: 'to-kotoka', label: 'To Kotoka', day: 0, startTime: '', kind: 'transfer', durationMinutes: null, out: true, arrival: null },
      { slug: 'cruise', label: 'Cruise', day: 0, startTime: '11:30', kind: 'experience', durationMinutes: 120 }
    ]
    const s = tripStops(layoutDay(linesToLayout(lines)), '2027-03-12', {})
    expect(s.map(x => [x.product, x.time])).toEqual([['cruise', '11:30'], ['to-kotoka', '13:30']])
    expect(lineForStop(lines, s[1]!)).toBe(lines[0])
  })
})

describe('what the guest gives', () => {
  it('starts with everyone on it and no day, so it follows the trip\'s last, and says what is missing', () => {
    expect(firstDeparture(3)).toEqual({ flight: '', at: '', out: true, people: 3, childSeats: 0, bags: 3 })
    expect(arrivalMissing(firstDeparture(1))).toBe('Add the flight number and when it leaves')
    expect(arrivalMissing({ flight: 'KL 590', at: '', out: true })).toBe('Add when it leaves')
  })
  it('may be the morning after the last day; a landing may not', () => {
    const f = { flight: 'KL 590', at: '00:30', day: 2, people: 1, childSeats: 0, bags: 1 }
    expect(cleanArrival({ ...f, out: true }, { guests: 2, nights: 1 })).toMatchObject({ day: 2, out: true })
    expect(cleanArrival(f, { guests: 2, nights: 1 })).not.toHaveProperty('day')
  })
  it('keeps a flight home on the first day of a trip there', () => {
    expect(cleanArrival({ flight: 'KL 590', at: '21:40', day: 0, people: 1, childSeats: 0, bags: 1, out: true }, { guests: 2, nights: 2 })).toMatchObject({ day: 0 })
    expect(anotherArrival(0, true)).toMatchObject({ day: 0, out: true })
    expect(anotherArrival(0)).not.toHaveProperty('day')
  })
  it('reads as one line', () => {
    expect(arrivalWords({ flight: 'KL 590', at: '21:40', people: 2, childSeats: 0, bags: 1, out: true })).toBe('Flight KL 590, leaves 21:40 · 2 people, 1 big bag')
    expect(arrivalWords({ flight: 'KL 590', at: '00:30', people: 1, childSeats: 0, bags: 1, out: true, nextDay: true })).toContain('leaves 00:30 the next morning')
  })
  it('prices by the car\'s day, with no flight or time sent', () => {
    const req = { stops: [{ product: 'to-kotoka', arrivals: [{ flight: 'KL 590', at: '00:30', day: 2, carDay: 1, people: 1, childSeats: 0, bags: 1, out: true }] }] }
    expect(withoutFlights(req)).toEqual({ stops: [{ product: 'to-kotoka', arrivals: [{ day: 1, people: 1, childSeats: 0, bags: 1, out: true }] }] })
  })
})

describe('a group\'s flights together', () => {
  const f = (flight: string, at: string, people: number, extra: Partial<Arrival> = {}): Arrival => ({ flight, at, day: 0, people, childSeats: 0, bags: people, ...extra })
  const opts = { guests: 6, max: 8, maxBags: 40 }
  it('puts people on the same flight in one car booking, earliest first', () => {
    expect(flightsTogether([f('KL 589', '19:10', 1), f('BA 81', '07:00', 2), f('KL 589', '19:10', 2, { childSeats: 1 })], opts)).toEqual({
      arrivals: [f('BA 81', '07:00', 2), f('KL 589', '19:10', 3, { childSeats: 1 })], left: 0, bagsLeft: 0
    })
  })
  it('says how many big bags are past what one flight takes', () => {
    expect(flightsTogether([f('KL 589', '19:10', 1, { bags: 30 }), f('KL 589', '19:10', 1, { bags: 30 })], opts)).toMatchObject({ arrivals: [{ people: 2, bags: 40 }], left: 0, bagsLeft: 20 })
  })
  it('keeps the same number on another day apart', () => {
    expect(flightsTogether([f('KL 589', '19:10', 1), f('KL 589', '19:10', 1, { day: 1 })], opts).arrivals).toHaveLength(2)
  })
  it('never more people than the group, or flights than one takes, and says how many are left out', () => {
    expect(flightsTogether([f('KL 589', '19:10', 4), f('BA 81', '07:00', 4, { childSeats: 3 })], opts)).toMatchObject({ arrivals: [{ people: 4 }, { people: 2 }], left: 2 })
    expect(flightsTogether([f('A1 1', '07:00', 1), f('A1 2', '08:00', 1)], { ...opts, max: 1 })).toMatchObject({ left: 1 })
  })
})
