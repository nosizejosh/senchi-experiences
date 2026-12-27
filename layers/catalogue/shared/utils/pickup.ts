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
 *
 * A drop-off for the flight home (#644, D298) is the same thing the other way:
 * each departure gives its flight and when it leaves, and the car leaves
 * early enough for the drive and the time to check in (`carToAirport()`).
 * A departure's `day` is the flight's own day, which may be the one after
 * the trip's last: a flight at 00:30 has its car the evening before.
 *
 * Flights landing close together can share cars (#737, D333), when whoever
 * books says so: `shareRides()` puts them together where that saves a car,
 * and the quote engine prices the cars each ride needs.
 *
 * Big bags a car when the product doesn't say (4), the wait from landing (45
 * minutes), arrivals a pick-up takes (8) and big bags an arrival (40) are
 * System → Planner's (#661, D275): `PICKUP_DEFAULTS` until the server says.
 */
import { PICKUP_DEFAULTS } from './plannerDefaults'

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
  /** A departure on a drop-off (#644): `at` is when the flight leaves */
  out?: true
  /** This flight's people may share cars with others landing close by (#737); set by whoever books */
  share?: true
  /** The server's: the ride it is in, when it shares one. `n` is the first flight's place in the list; the cars leave after the `last` one lands */
  ride?: Ride
  /** The server's, on a departure: when its car leaves, on the line's own day */
  carAt?: string
  /** The server's, on a departure: the flight leaves the day after the car */
  nextDay?: true
}

/** Flights that share cars (#737): the first and last to land, 'HH:MM' */
export interface Ride { n: number, first: string, last: string }

/** What the quote engine needs from an arrival: no flight number, and the landing time only to share cars (#737); `ride` only on a booking that already shares, which keeps it */
export type ArrivalCount = Pick<Arrival, 'people' | 'childSeats' | 'bags' | 'share' | 'ride'> & { day?: number, at?: string }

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
  const room = Math.max(1, bagsPerCar ?? PICKUP_DEFAULTS.bagsPerCar)
  return Math.max(Math.ceil(people / Math.max(1, seats)), Math.ceil(bags / room), 1)
}

/** The line under the price: "A car for up to 4 and 4 big bags", "2 cars for 6 people and 9 big bags" */
export function carWords(cars: number, a: Pick<Arrival, 'people' | 'bags'>, seats: number, bagsPerCar: number | null | undefined, unit = { one: 'car', many: 'cars' }): string {
  const room = Math.max(1, bagsPerCar ?? PICKUP_DEFAULTS.bagsPerCar)
  if (cars === 1) return `A ${unit.one} for up to ${seats} and ${room} big ${room === 1 ? 'bag' : 'bags'}`
  const bags = Math.max(0, Math.floor(a.bags))
  return `${cars} ${unit.many} for ${a.people === 1 ? '1 person' : `${a.people} people`} and ${bags === 1 ? '1 big bag' : `${bags} big bags`}`
}

const minutesOf = (at: string) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3, 5))

/**
 * Which flights share cars (#737, D333): lists of places in `arrivals`, each
 * earliest first; a flight with a car of its own is a list of one. Only
 * flights that said they may (`share`), landing on the same day, the first no
 * more than `window` minutes before the last, and with no more children's
 * seats together than the partner has. Of the ways to do that, the one with
 * the fewest cars, and of those the one where people wait least: nobody waits
 * for a flight that doesn't save a car.
 */
export function shareRides(arrivals: ArrivalCount[], o: { window: number, seats: number, bagsPerCar: number | null | undefined, childSeats?: number | null }): number[][] {
  const rides: number[][] = []
  const byDay = new Map<number, number[]>()
  arrivals.forEach((a, i) => {
    if (!a.share || !isClock(a.at) || !(o.window > 0)) rides.push([i])
    else byDay.set(a.day ?? 0, [...(byDay.get(a.day ?? 0) ?? []), i])
  })
  const at = (i: number) => minutesOf(arrivals[i]!.at!)
  for (const list of byDay.values()) {
    list.sort((x, y) => at(x) - at(y) || x - y)
    // best[k]: the first k flights of the day, in runs of neighbours
    const best: Array<{ cars: number, wait: number, rides: number[][] }> = [{ cars: 0, wait: 0, rides: [] }]
    for (let k = 1; k <= list.length; k++) {
      for (let from = k - 1; from >= 0; from--) {
        const run = list.slice(from, k)
        const last = at(run.at(-1)!)
        const all = together(run.map(i => arrivals[i]!))
        if (run.length > 1 && (last - at(run[0]!) > o.window || (o.childSeats != null && all.childSeats > o.childSeats))) continue
        const cars = best[from]!.cars + carsFor(all, o.seats, o.bagsPerCar)
        const wait = best[from]!.wait + run.reduce((n, i) => n + (last - at(i)) * arrivals[i]!.people, 0)
        const was = best[k]
        if (!was || cars < was.cars || (cars === was.cars && wait < was.wait)) best[k] = { cars, wait, rides: [...best[from]!.rides, run] }
      }
    }
    rides.push(...best[list.length]!.rides)
  }
  return rides.sort((a, b) => a[0]! - b[0]!)
}

/** Everyone in a ride, their children's seats and big bags, added up */
export const together = (list: Array<Pick<Arrival, 'people' | 'childSeats' | 'bags'>>) => ({
  people: list.reduce((n, a) => n + a.people, 0),
  childSeats: list.reduce((n, a) => n + a.childSeats, 0),
  bags: list.reduce((n, a) => n + a.bags, 0)
})

/** What sharing means for one flight, on its card and its booking line (#737): the first to land has the cars, the rest ride in them */
export function rideWords(at: string, ride: Ride, first: boolean): string {
  const wait = minutesOf(ride.last) - minutesOf(at)
  const leaves = wait > 0 ? `leaves once the ${ride.last} flight is in, about ${wait} minutes later` : 'leaves once everyone is in'
  return first ? `shared with the flights landing by ${ride.last}; ${leaves}` : `rides with the ${ride.first} flight; ${leaves}`
}

/** Why an arrival can't be priced as asked, in the guide's words; null when it can */
export function childSeatsProblem(asked: number, has: number | null | undefined): string | null {
  if (has == null || asked <= has) return null
  if (has === 0) return 'This pick-up has no children\'s seats. For one, use Ask a person at the top.'
  return `This pick-up has ${has === 1 ? '1 children\'s seat' : `${has} children's seats`}. For more, use Ask a person at the top.`
}

/** A fresh arrival for a group: everyone on it, a big bag each, no flight or time yet */
export const firstArrival = (people: number): Arrival => ({ flight: '', at: '', people: Math.max(1, people), childSeats: 0, bags: Math.max(1, people) })

/** The flight home: everyone on it. With no day of its own it's the trip's last, however many nights the trip gets, until the guest says otherwise (#644) */
export const firstDeparture = (people: number): Arrival => ({ ...firstArrival(people), out: true })

/**
 * When the car leaves for a flight home, and on which day of the trip: the
 * partner's minutes at the airport plus the drive before the flight, down to
 * five minutes. The day before the flight's when that crosses midnight.
 */
export function carToAirport(flight: { at: string, day: number }, leadMinutes: number, driveMinutes: number): { day: number, at: string, minutes: number } {
  let t = Number(flight.at.slice(0, 2)) * 60 + Number(flight.at.slice(3, 5)) - leadMinutes - driveMinutes
  let day = flight.day
  while (t < 0) {
    t += 24 * 60
    day--
  }
  t = Math.floor(t / 5) * 5
  return { day, at: `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`, minutes: t }
}

/** Why a flight home doesn't fit the trip, in the guide's words; null when its car leaves on one of the trip's days */
export function departureProblem(car: { day: number, at: string }, lastDay: number): string | null {
  if (car.day > lastDay) return `The car for that flight leaves at ${car.at} the day after your trip ends. Add a night, or use Ask a person at the top.`
  if (car.day < 0) return `The car for that flight leaves at ${car.at} the day before your trip starts. Pick a later flight.`
  return null
}

/** Another arrival: one person until the guest says more */
export const anotherArrival = (day?: number, out = false): Arrival => ({ flight: '', at: '', ...(day != null && (day || out) ? { day } : {}), people: 1, childSeats: 0, bags: 1, ...(out ? { out: true as const } : {}) })

/**
 * An arrival from the phone or a request, kept to what makes sense: counts in
 * range, a flight only if it reads as one, a time only if it's a clock time.
 * Null for something that isn't an arrival.
 */
export function cleanArrival(x: unknown, opts: { guests: number, nights: number, maxBags?: number }): Arrival | null {
  if (!x || typeof x !== 'object') return null
  const a = x as Record<string, unknown>
  const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? v as number : null
  const people = int(a.people, 1, Math.max(1, opts.guests))
  if (people == null) return null
  const childSeats = Math.min(int(a.childSeats, 0, 200) ?? 0, people)
  const bags = int(a.bags, 0, opts.maxBags ?? PICKUP_DEFAULTS.maxBags) ?? 0
  const out = a.out === true
  // A flight home may leave the morning after the last day
  const said = int(a.day, 0, Math.max(0, opts.nights) + (out ? 1 : 0))
  // The first day goes without saying for a landing; a flight home with no day is the last day's, so its first day is said
  const day = out ? said : said || null
  return { flight: normaliseFlight(a.flight) ?? '', at: isClock(a.at) ? a.at : '', ...(day != null ? { day } : {}), people, childSeats, bags, ...(out ? { out: true as const } : a.share === true ? { share: true as const } : {}) }
}

/**
 * A plan request with each arrival's flight and landing time taken out
 * (#540): pricing needs only the people, children's seats, big bags and
 * day, so the flight goes to the server only when the guest books. A
 * departure's day is its car's here (`carDay`, the planner's), since that's
 * the day a car is needed (#644). Flights that may share cars (#737) keep
 * their landing time, which decides who rides together.
 */
export function withoutFlights<T extends Record<string, unknown>>(request: T): T {
  if (!Array.isArray(request.stops)) return request
  return { ...request, stops: request.stops.map(s => s && typeof s === 'object' && Array.isArray((s as { arrivals?: unknown }).arrivals)
    ? { ...s, arrivals: (s as { arrivals: Array<Record<string, unknown>> }).arrivals.map(({ flight: _f, at, carDay, ...rest }) => typeof carDay === 'number' ? { ...rest, day: carDay } : rest.share ? { ...rest, at } : rest) }
    : s) }
}

/** What's still missing before an arrival can be booked */
export function arrivalMissing(a: Pick<Arrival, 'flight' | 'at' | 'out'>): string | null {
  const when = a.out ? 'when it leaves' : 'when it lands'
  if (!normaliseFlight(a.flight) && !isClock(a.at)) return `Add the flight number and ${when}`
  if (!normaliseFlight(a.flight)) return 'Add the flight number'
  if (!isClock(a.at)) return `Add ${when}`
  return null
}

/** One line for an arrival on a booking: "Flight KL 589, lands 16:20 · 3 people, 1 children's seat, 4 big bags"; a flight home "leaves 21:40" */
export function arrivalWords(a: Pick<Arrival, 'at' | 'people' | 'childSeats' | 'bags' | 'out' | 'nextDay' | 'ride'> & { /** gone once the guest is forgotten */ flight?: string }): string {
  const who = [a.people === 1 ? '1 person' : `${a.people} people`]
  if (a.childSeats) who.push(a.childSeats === 1 ? '1 children\'s seat' : `${a.childSeats} children's seats`)
  who.push(a.bags === 1 ? '1 big bag' : `${a.bags} big bags`)
  const flight = a.flight ? `Flight ${a.flight}` : a.flight === '' ? 'Flight to add' : 'A flight'
  return `${flight}${a.at ? `, ${a.out ? 'leaves' : 'lands'} ${a.at}${a.nextDay ? ' the next morning' : ''}` : ''} · ${who.join(', ')}${a.ride && a.at ? ` · shares cars with the flights landing ${a.ride.first === a.ride.last ? `at ${a.ride.first}` : `${a.ride.first} to ${a.ride.last}`}` : ''}`
}

/**
 * The flights a group's members gave, as the organiser's planner starts with
 * them (#644, D298): people on the same flight share its car or cars, their
 * people, children's seats and big bags added up; earliest first. Never more
 * people than the group, nor more flights than one product takes: `left` says
 * how many people that leaves out, and `bagsLeft` how many big bags are past
 * what one flight can have, for the planner to say so.
 */
export function flightsTogether(list: Arrival[], opts: { guests: number, max: number, maxBags: number }): { arrivals: Arrival[], left: number, bagsLeft: number } {
  const by = new Map<string, Arrival>()
  for (const f of [...list].sort((a, b) => (a.day ?? 0) - (b.day ?? 0) || a.at.localeCompare(b.at) || a.flight.localeCompare(b.flight))) {
    const key = `${f.day ?? 0}|${f.at}|${f.flight}`
    const was = by.get(key)
    by.set(key, was ? { ...was, people: was.people + f.people, childSeats: was.childSeats + f.childSeats, bags: was.bags + f.bags } : { ...f })
  }
  let room = opts.guests
  let left = 0
  let bagsLeft = 0
  const arrivals: Arrival[] = []
  for (const f of by.values()) {
    const people = arrivals.length < opts.max ? Math.min(f.people, room) : 0
    left += f.people - people
    if (!people) continue
    room -= people
    const bags = Math.min(f.bags, opts.maxBags)
    bagsLeft += f.bags - bags
    arrivals.push({ ...f, people, childSeats: Math.min(f.childSeats, people), bags })
  }
  return { arrivals, left, bagsLeft }
}
