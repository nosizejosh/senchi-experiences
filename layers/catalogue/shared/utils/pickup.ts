/**
 * Airport pick-ups (#540, D262): a transfer product marked "Picks up from
 * the airport" asks each arrival for its flight, when it lands (Ghana time),
 * how many people, children's seats and big bags. Cars are the larger of
 * people ÷ seats a car and bags ÷ big bags a car, rounded up; the quote
 * engine prices them per car (D39). Pure and unit-tested
 * (tests/unit/catalogue/pickup.test.ts).
 *
 * The flight is guest data: it goes to the guest, the host's staff and the
 * pick-up's partner, never to the public API, logs or audit details.
 */

/** Big bags a car when the product doesn't say */
export const DEFAULT_BAGS_PER_CAR = 4
/** Minutes from landing to the car leaving: through immigration, bags and customs (an estimate, like the drive) */
export const AIRPORT_WAIT_MINUTES = 45
/** Arrivals on one pick-up stop */
export const MAX_ARRIVALS = 8
/** Big bags for one arrival */
export const MAX_BAGS = 40

/** What the guest tells me about one arrival */
export interface Arrival {
  /** Like "KL 589": airline letters and digits; '' until the guest types it */
  flight: string
  /** 'HH:MM' Ghana time it lands; '' until the guest sets it */
  at: string
  /** The day of the trip it lands on: 0 is the first day */
  day?: number
  people: number
  childSeats: number
  bags: number
}

/** What the quote engine needs from an arrival: no flight */
export type ArrivalCount = Pick<Arrival, 'people' | 'childSeats' | 'bags'> & { day?: number }

const FLIGHT = /^([A-Z0-9]{2}[A-Z]?)\s?(\d{1,4}[A-Z]?)$/
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/

/** "kl589", "KL 589", " kl  589 " → "KL 589"; null for anything that isn't a flight number */
export function normaliseFlight(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const m = text.trim().toUpperCase().replace(/\s+/g, ' ').match(FLIGHT)
  // An airline code has a letter in it (KL, BA, 5Z, ET): "123 45" is not a flight
  if (!m || !/[A-Z]/.test(m[1]!)) return null
  return `${m[1]} ${m[2]}`
}

export const isClock = (s: unknown): s is string => typeof s === 'string' && CLOCK.test(s)

/** Cars for one arrival: enough seats for everyone and room for every big bag */
export function carsFor(a: Pick<Arrival, 'people' | 'bags'>, seats: number, bagsPerCar: number | null | undefined): number {
  const people = Math.max(1, Math.floor(a.people))
  const bags = Math.max(0, Math.floor(a.bags))
  const room = Math.max(1, bagsPerCar ?? DEFAULT_BAGS_PER_CAR)
  return Math.max(Math.ceil(people / Math.max(1, seats)), Math.ceil(bags / room), 1)
}

/** The line under the price: "A car for up to 4 and 4 big bags", "2 cars for 6 people and 9 big bags" */
export function carWords(cars: number, a: Pick<Arrival, 'people' | 'bags'>, seats: number, bagsPerCar: number | null | undefined): string {
  const room = Math.max(1, bagsPerCar ?? DEFAULT_BAGS_PER_CAR)
  if (cars === 1) return `A car for up to ${seats} and ${room} big ${room === 1 ? 'bag' : 'bags'}`
  const bags = Math.max(0, Math.floor(a.bags))
  return `${cars} cars for ${a.people === 1 ? '1 person' : `${a.people} people`} and ${bags === 1 ? '1 big bag' : `${bags} big bags`}`
}

/** Why an arrival can't be priced as asked, in the guide's words; null when it can */
export function childSeatsProblem(asked: number, has: number | null | undefined): string | null {
  if (has == null || asked <= has) return null
  if (has === 0) return 'This pick-up has no children\'s seats. For one, use Ask a person at the top.'
  return `This pick-up has ${has === 1 ? '1 children\'s seat' : `${has} children's seats`}. For more, use Ask a person at the top.`
}

/** A fresh arrival for a group: everyone on it, a big bag each, no flight or time yet */
export const firstArrival = (people: number): Arrival => ({ flight: '', at: '', people: Math.max(1, people), childSeats: 0, bags: Math.max(1, people) })

/** Another arrival: one person until the guest says more */
export const anotherArrival = (day = 0): Arrival => ({ flight: '', at: '', ...(day ? { day } : {}), people: 1, childSeats: 0, bags: 1 })

/**
 * An arrival from the phone or a request, kept to what makes sense: counts in
 * range, a flight only if it reads as one, a time only if it's a clock time.
 * Null for something that isn't an arrival.
 */
export function cleanArrival(x: unknown, opts: { guests: number, nights: number }): Arrival | null {
  if (!x || typeof x !== 'object') return null
  const a = x as Record<string, unknown>
  const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? v as number : null
  const people = int(a.people, 1, Math.max(1, opts.guests))
  if (people == null) return null
  const childSeats = Math.min(int(a.childSeats, 0, 200) ?? 0, people)
  const bags = int(a.bags, 0, MAX_BAGS) ?? 0
  const day = int(a.day, 0, Math.max(0, opts.nights)) ?? 0
  return { flight: normaliseFlight(a.flight) ?? '', at: isClock(a.at) ? a.at : '', ...(day ? { day } : {}), people, childSeats, bags }
}

/**
 * A plan request with each arrival's flight and landing time taken out
 * (#540): pricing needs only the people, children's seats, big bags and
 * day, so the flight goes to the server only when the guest books.
 */
export function withoutFlights<T extends Record<string, unknown>>(request: T): T {
  if (!Array.isArray(request.stops)) return request
  return { ...request, stops: request.stops.map(s => s && typeof s === 'object' && Array.isArray((s as { arrivals?: unknown }).arrivals)
    ? { ...s, arrivals: (s as { arrivals: Array<Record<string, unknown>> }).arrivals.map(({ flight: _f, at: _a, ...rest }) => rest) }
    : s) }
}

/** What's still missing before an arrival can be booked */
export function arrivalMissing(a: Pick<Arrival, 'flight' | 'at'>): string | null {
  if (!normaliseFlight(a.flight) && !isClock(a.at)) return 'Add the flight number and when it lands'
  if (!normaliseFlight(a.flight)) return 'Add the flight number'
  if (!isClock(a.at)) return 'Add when it lands'
  return null
}

/** One line for an arrival on a booking: "Flight KL 589, lands 16:20 · 3 people, 1 children's seat, 4 big bags" */
export function arrivalWords(a: Pick<Arrival, 'at' | 'people' | 'childSeats' | 'bags'> & { /** gone once the guest is forgotten */ flight?: string }): string {
  const who = [a.people === 1 ? '1 person' : `${a.people} people`]
  if (a.childSeats) who.push(a.childSeats === 1 ? '1 children\'s seat' : `${a.childSeats} children's seats`)
  who.push(a.bags === 1 ? '1 big bag' : `${a.bags} big bags`)
  const flight = a.flight ? `Flight ${a.flight}` : a.flight === '' ? 'Flight to add' : 'A flight'
  return `${flight}${a.at ? `, lands ${a.at}` : ''} · ${who.join(', ')}`
}
