/**
 * The quote engine (#111, D39): prices a day or stay for a group from the
 * published products of an occasion's bundle, checks each stop's schedule
 * for the date, and applies the policy's deposit. Pure and unit-tested
 * (tests/unit/catalogue/quote.test.ts); the server feeds it database rows,
 * so every amount comes from the server, never from the request.
 *
 * Units by price basis:
 * - per person: one per guest, at least the product's minimum;
 * - group: one price per group of up to maxGuests (one group if no maximum);
 * - car: one per car of maxGuests seats; with no seat count the stop is
 *   "to confirm" rather than guessed;
 * - night: rooms (maxGuests guests a room) × nights; "to confirm" with no
 *   room size.
 * A stop without a guest price is "to confirm" too, and the total is only
 * complete when every stop is priced.
 *
 * Shares (#207): a stop may be for part of the group, so two units put
 * together are each priced (and their rooms counted) for their own guests.
 *
 * Minimum nights (#215): a stay needs at least its own minimum, or more
 * where the rule for the arrival weekday asks for it ("arrive Friday or
 * Saturday: at least 2 nights"); fewer is `too_short`, with the number.
 *
 * Days (#201): a trip with nights has days 0 (arrival) to `nights` (the day
 * you leave). Each stop is checked on its own day's date; a stay is checked
 * on every night it covers, and the worst night wins.
 *
 * Rates by night (#209, D313): a stay's nights may cost a weekday, weekend or
 * peak rate (stayRates.ts). The amount adds each night at its own rate; with
 * more than one rate the line's unit price is null and `nightRates` says how
 * many nights cost what. A stay on a later day pays for the nights from its
 * day, the ones it holds.
 *
 * Places taken (#274, D314): a stay's nights already sold or held, with what
 * the rooms sharing its space have sold, come in as `taken` by date, so a sold
 * night reads as full. A departure's places left come in as `free` (#734,
 * D332), from the slots booking uses: one without room for the group is in
 * `fullTimes`, and a day with none that has room is full. `soldOut` says when
 * no one could book it, rather than only this group.
 *
 * Airport pick-ups (#540, D262): a car stop with `arrivals` gives one line
 * per arrival, each on its own day, for the cars that arrival needs (seats
 * and big bags, carsFor()). `arrival` on the line is its place in the list.
 * Flights that share cars (#737, D333): the first to land has the ride's cars
 * and their price, the others' lines have none and cost nothing.
 */
import { carWords, carsFor, rideWords, shareRides, together, type ArrivalCount, type Ride } from './pickup'
import { nightGroups, nightsTotal, peakOn, type NightRateGroup, type StayRates } from './stayRates'


export type PriceBasis = 'per_person' | 'group' | 'car' | 'night'
/** too_short: a stay booked for fewer nights than its minimum for that arrival day (#215) */
export type StopAvailability = 'open' | 'closed' | 'full' | 'on_request' | 'too_short'

export interface QuoteRule {
  daysOfWeek: number[]
  startTimes: string[]
  capacityPerSlot: number
  validFrom: string
  validTo: string | null
  /** Stays: the fewest nights for an arrival on these days (#215) */
  minNights?: number | null
}

export interface QuoteException {
  onDate: string
  closed: boolean
  capacity: number | null
}

export interface QuoteStop {
  product: string
  label: string
  /** null for a stop that isn't published yet: no units, no price */
  priceBasis: PriceBasis | null
  guestPricePesewas: number | null
  /** Why there is no price, when it isn't one to confirm: a trip these cars don't make (#1121) */
  priceNote?: string
  minGuests: number
  maxGuests: number | null
  bookingMode: string | null
  rules: QuoteRule[]
  exceptions: QuoteException[]
  /** Which day of the trip: 0 is the arrival day (the default) */
  day?: number
  /** Stays: the fewest nights whatever the arrival day (#215); defaults to 1 */
  minNights?: number
  /** How many of the group this stop is for (#207): two flats put together each take their share. Defaults to everyone */
  guests?: number
  /** The product's kind (stay_night, experience, …): which taxes apply (#549, D215) */
  kind?: string | null
  /** An airport pick-up's arrivals (#540, D262): one line each, cars from its people and big bags */
  arrivals?: ArrivalCount[]
  /** Big bags a car for a pick-up; 4 when not set */
  bagsPerCar?: number | null
  /** A pick-up's flights may share cars when they land within this many minutes (#737), and the children's seats the partner has */
  shareMinutes?: number
  childSeats?: number | null
  /** What one of a car stop is called: a minibus (#1012, D419); a car when missing */
  unit?: { one: string, many: string }
  /** Stays: weekend and peak prices over the guest price, which is the weekday's (#209); null or missing for one price */
  rates?: StayRates | null
  /** Stays: rooms that can't be sold, by night (#274): `takenByNight()`; missing when none */
  taken?: Record<string, number>
  /** Departures: places left on those with a slot, by `departureKey()` (#734); one that isn't here has all its schedule's places */
  free?: Record<string, number>
}

export interface QuoteInput {
  /** YYYY-MM-DD, local (Africa/Accra) */
  date: string
  guests: number
  /** For stays; defaults to 1 */
  nights?: number
  depositPercent: number
  /** The policy's days before the date that the balance is due (#32); none = pay in full */
  balanceDaysBefore?: number | null
  /** Today in Ghana, YYYY-MM-DD: a balance that would be due by today means paying in full now (D57) */
  today?: string
  /** An offer code's amount off the whole total (#275, D100); never more than the total */
  discountPesewas?: number
}

export interface QuoteLine {
  /** The product's kind, for its taxes (#549, D215); null for a stop not published yet */
  kind: string | null
  product: string
  label: string
  units: number | null
  unitLabel: string
  unitPricePesewas: number | null
  amountPesewas: number | null
  availability: StopAvailability
  /** The departures with room for the group; when the day is full, all of them */
  startTimes: string[]
  /** The departures that day without room for the group (#734); missing when they all have it */
  fullTimes?: string[]
  /** Those of `fullTimes` with nothing left that anyone could book (#734) */
  soldOutTimes?: string[]
  /** Full, and sold out: not only for a group this size (#734) */
  soldOut?: true
  note: string | null
  /** The day of the trip and its date, YYYY-MM-DD (#201) */
  day: number
  date: string
  /** A stay that's too short: the nights it needs from this arrival day (#215) */
  minNights: number | null
  /** An airport pick-up's line: which arrival it is, 0 first (#540) */
  arrival?: number
  /** A pick-up's line whose flight shares cars (#737) */
  ride?: Ride
  /** A stay's nights by rate (#209); missing when every night is the weekday rate. With more than one, the unit price is null */
  nightRates?: NightRateGroup[]
}

export interface Quote {
  date: string
  guests: number
  nights: number
  lines: QuoteLine[]
  /** Sum of the priced lines */
  pricedTotalPesewas: number
  /** Taken off the priced lines by an offer code (#275, D100); 0 without one or while a line has no price */
  discountPesewas: number
  /** Only when every line is priced: the lines, less any discount */
  totalPesewas: number | null
  perPersonPesewas: number | null
  /** Paid at booking: the policy's deposit, or everything when there is no balance to wait for (D57) */
  depositPesewas: number | null
  /** The rest, due on `balanceDueDate`; 0 when paying in full */
  balancePesewas: number | null
  /** YYYY-MM-DD, or null when there is no balance */
  balanceDueDate: string | null
  /** No stop is closed or full on the date */
  bookable: boolean
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
export const isIsoDate = (s: string) => DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
/** 0 = Sunday … 6 = Saturday; Ghana has no daylight saving, so the UTC weekday of the date is its local weekday */
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

const DAY_MS = 86_400_000
/** The date `n` days after `date` */
export const addDaysIso = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
const WORST: Record<StopAvailability, number> = { open: 0, on_request: 1, too_short: 2, full: 3, closed: 4 }
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** How many units a stop needs for a group: people, groups, cars or room nights by its price basis (exported for company rate cards, #63, D223) */
const CAR = { one: 'car', many: 'cars' }
export function units(stop: Pick<QuoteStop, 'priceBasis' | 'maxGuests' | 'minGuests' | 'unit'>, guests: number, nights: number): { units: number | null, unitLabel: string, note: string | null } {
  const seats = stop.maxGuests
  if (!stop.priceBasis) return { units: null, unitLabel: '', note: null }
  switch (stop.priceBasis) {
    case 'per_person': {
      const n = Math.max(guests, stop.minGuests)
      return { units: n, unitLabel: plural(n, 'person', 'people'), note: n > guests ? `Minimum ${stop.minGuests} people` : null }
    }
    case 'group': {
      const n = seats ? Math.ceil(guests / seats) : 1
      return { units: n, unitLabel: plural(n, 'group', 'groups'), note: seats && n > 1 ? `Up to ${seats} people a group` : null }
    }
    case 'car': {
      const car = stop.unit ?? CAR
      if (!seats) return { units: null, unitLabel: car.many, note: `Number of ${car.many} to confirm for your group` }
      const n = Math.ceil(guests / seats)
      return { units: n, unitLabel: plural(n, car.one, car.many), note: `Up to ${seats} people a ${car.one}` }
    }
    case 'night': {
      if (!seats) return { units: null, unitLabel: 'room nights', note: 'Rooms to confirm for your group' }
      const rooms = Math.ceil(guests / seats)
      const n = rooms * nights
      return { units: n, unitLabel: `${plural(rooms, 'room', 'rooms')} × ${plural(nights, 'night', 'nights')}`, note: `Up to ${seats} people a room` }
    }
  }
}

/** A departure in `QuoteStop.free`: its date, and its start time ('' for an all-day one) */
export const departureKey = (date: string, startTime: string) => `${date} ${startTime}`

/**
 * The places each departure has on one date, by start time ('' when a rule
 * gives none): the exception's for that day, else the larger of the rules
 * that share the time. Slots are made from this too (`slotsFor()`).
 */
export function placesByTime(rules: Array<Pick<QuoteRule, 'startTimes' | 'capacityPerSlot'>>, capacity: number | null | undefined): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of rules) {
    for (const t of r.startTimes.length ? r.startTimes : ['']) out.set(t, capacity ?? Math.max(out.get(t) ?? 0, r.capacityPerSlot))
  }
  return new Map([...out].sort(([a], [b]) => a.localeCompare(b)))
}

type DayOpen = Pick<QuoteLine, 'availability' | 'startTimes' | 'fullTimes' | 'soldOutTimes' | 'soldOut'>
const placesOf = (a: DayOpen) => ({ ...(a.fullTimes ? { fullTimes: a.fullTimes } : {}), ...(a.soldOutTimes ? { soldOutTimes: a.soldOutTimes } : {}), ...(a.soldOut ? { soldOut: a.soldOut } : {}) })

function availability(stop: QuoteStop, date: string, needed: number): DayOpen {
  const ex = stop.exceptions.find(e => e.onDate === date)
  if (ex?.closed) return { availability: 'closed', startTimes: [] }
  const day = weekday(date)
  const rules = stop.rules.filter(r => r.daysOfWeek.includes(day) && r.validFrom <= date && (!r.validTo || r.validTo >= date))
  if (!stop.rules.length) return { availability: 'on_request', startTimes: [] }
  if (!rules.length) return { availability: 'closed', startTimes: [] }
  if (stop.priceBasis === 'night') {
    // A night is one thing to sell, whatever its check-in times
    const capacity = ex?.capacity ?? Math.max(...rules.map(r => r.capacityPerSlot))
    const startTimes = [...new Set(rules.flatMap(r => r.startTimes))].sort()
    return { availability: needed + (stop.taken?.[date] ?? 0) > capacity ? 'full' : 'open', startTimes }
  }
  const left = [...placesByTime(rules, ex?.capacity)].map(([time, places]) => ({ time, places: stop.free?.[departureKey(date, time)] ?? places }))
  const times = (list: typeof left) => list.map(d => d.time).filter(Boolean)
  const room = left.filter(d => d.places >= needed)
  const fullTimes = times(left.filter(d => d.places < needed))
  const gone = left.filter(d => d.places < fewest(stop))
  const soldOutTimes = times(gone)
  const full = { ...(fullTimes.length ? { fullTimes } : {}), ...(soldOutTimes.length ? { soldOutTimes } : {}) }
  if (room.length) return { availability: 'open', startTimes: times(room), ...full }
  return { availability: 'full', startTimes: times(left), ...full, ...(gone.length === left.length ? { soldOut: true as const } : {}) }
}

/** The fewest places one booking of a stop takes: its smallest group's, else one car or group */
export const fewest = (stop: Pick<QuoteStop, 'priceBasis' | 'minGuests'>) => stop.priceBasis === 'per_person' ? Math.max(1, stop.minGuests) : 1

/** The places a line takes from a departure, off a copy of the stop: the next line of the same stop sees what's left. The first with room, as booking places it */
function takeDeparture(stop: QuoteStop, date: string, needed: number): QuoteStop {
  const a = availability(stop, date, needed)
  if (a.availability !== 'open') return stop
  const rules = stop.rules.filter(r => r.daysOfWeek.includes(weekday(date)) && r.validFrom <= date && (!r.validTo || r.validTo >= date))
  const key = departureKey(date, a.startTimes[0] ?? '')
  const places = stop.free?.[key] ?? placesByTime(rules, stop.exceptions.find(e => e.onDate === date)?.capacity).get(a.startTimes[0] ?? '') ?? 0
  return { ...stop, free: { ...stop.free, [key]: places - needed } }
}

/** An airport pick-up's line for one arrival (#540, D262): its own day, its own cars */
function arrivalLine(stop: QuoteStop, a: ArrivalCount, i: number, input: QuoteInput, nights: number, shared: Shared | null): QuoteLine {
  const day = Math.min(Math.max(0, Math.floor(a.day ?? stop.day ?? 0)), nights)
  const date = addDaysIso(input.date, day)
  const seats = stop.maxGuests
  // In a shared ride the first flight has everyone's cars; the others need none of their own
  const rides = shared && !shared.first
  const all = shared?.first ? shared.all : a
  const cars = !seats ? null : rides ? 0 : carsFor(all, seats, stop.bagsPerCar)
  const av = availability(stop, date, cars ?? 1)
  const unitPrice = stop.guestPricePesewas
  const car = stop.unit ?? CAR
  return {
    kind: stop.kind ?? null,
    product: stop.product,
    label: stop.label,
    units: cars,
    // Partners read this in their messages: who has the cars, and who is in them (#737)
    unitLabel: cars == null ? car.many : !shared ? plural(cars, car.one, car.many) : rides ? `${plural(a.people, 'person', 'people')} in the ${shared.ride.first} flight's ${car.many}` : `${plural(cars, car.one, car.many)} for ${shared.flights} flights, ${shared.ride.first} to ${shared.ride.last}`,
    unitPricePesewas: unitPrice,
    amountPesewas: unitPrice != null && cars != null ? unitPrice * cars : null,
    availability: stop.bookingMode === 'on_request' && av.availability === 'open' ? 'on_request' : av.availability,
    startTimes: av.startTimes,
    ...placesOf(av),
    note: unitPrice == null ? 'Price to confirm with the partner' : cars == null ? `Number of ${car.many} to confirm for your group` : [rides ? null : carWords(cars, all, seats!, stop.bagsPerCar, car), shared ? rideWords(a.at!, shared.ride, shared.first) : null].filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase()),
    day,
    date,
    minNights: null,
    arrival: i,
    ...(shared ? { ride: shared.ride } : {})
  }
}

interface Shared { ride: Ride, first: boolean, flights: number, all: Pick<ArrivalCount, 'people' | 'bags'> }

/** Each arrival's shared ride (#737), or null with cars of its own */
function sharedRides(stop: QuoteStop): Array<Shared | null> {
  const list = stop.arrivals!
  const out: Array<Shared | null> = list.map(() => null)
  if (!stop.maxGuests) return out
  // A booking that shares keeps its rides whatever the settings and the product say since (D333)
  const kept = new Map<number, number[]>()
  list.forEach((a, i) => { if (a.ride) kept.set(a.ride.n, [...(kept.get(a.ride.n) ?? []), i]) })
  const runs = kept.size ? [...kept.values()] : stop.shareMinutes ? shareRides(list, { window: stop.shareMinutes, seats: stop.maxGuests, bagsPerCar: stop.bagsPerCar, childSeats: stop.childSeats }) : []
  for (const r of runs) {
    const run = [...r].sort((x, y) => list[x]!.at!.localeCompare(list[y]!.at!) || x - y)
    if (run.length < 2) continue
    const ride = { n: run[0]!, first: list[run[0]!]!.at!, last: list[run.at(-1)!]!.at! }
    const all = together(run.map(i => list[i]!))
    for (const i of run) out[i] = { ride, first: i === run[0], flights: run.length, all }
  }
  return out
}

export function quoteDay(stops: QuoteStop[], input: QuoteInput): Quote {
  const guests = Math.max(1, Math.floor(input.guests))
  const nights = Math.max(1, Math.floor(input.nights ?? 1))
  const lines: QuoteLine[] = stops.flatMap((stop): QuoteLine | QuoteLine[] => {
    if (stop.arrivals?.length && stop.priceBasis === 'car') {
      // Each arrival's cars come off the day's before the next one's are counted (#734)
      let left = stop
      const shared = sharedRides(stop)
      const lines = stop.arrivals.map((a, i) => {
        const line = arrivalLine(left, a, i, input, nights, shared[i]!)
        if (line.units !== 0) left = takeDeparture(left, line.date, line.units ?? 1)
        return line
      })
      // Whoever rides in another flight's cars is as sure of them as that flight is
      return lines.map(l => l.ride && l.ride.n !== l.arrival ? { ...l, availability: lines[l.ride.n]!.availability, ...(lines[l.ride.n]!.soldOut ? { soldOut: true as const } : {}) } : l)
    }
    const share = stop.guests ? Math.min(Math.max(1, Math.floor(stop.guests)), guests) : guests
    // Its own day, kept inside the trip; a stay covers every night from its day (#201)
    const day = Math.min(Math.max(0, Math.floor(stop.day ?? 0)), nights)
    // The nights a stay covers, so what it costs is what it holds (#209); at least one
    const stayNights = Math.max(1, nights - day)
    const u = units(stop, share, stop.priceBasis === 'night' ? stayNights : nights)
    const needed = stop.priceBasis === 'per_person' ? (u.units ?? share) : (u.units ?? 1)
    const date = addDaysIso(input.date, day)
    let a = availability(stop, date, needed)
    if (stop.priceBasis === 'night') {
      // Rooms are counted per night against each night's capacity, not rooms × nights
      const rooms = units(stop, share, 1).units ?? 1
      a = availability(stop, date, rooms)
      for (let n = 1; n < nights - day; n++) {
        const each = availability(stop, addDaysIso(date, n), rooms)
        if (WORST[each.availability] > WORST[a.availability]) a = { ...each, startTimes: a.startTimes }
      }
    }
    // Too few nights for this arrival day: the stay says how many it needs (#215)
    let minNights: number | null = null
    if (stop.priceBasis === 'night' && a.availability !== 'closed' && a.availability !== 'full') {
      const need = minNightsOn(stop, date)
      if (nights - day < need.nights) {
        a = { ...a, availability: 'too_short' }
        minNights = need.nights
      }
    }
    // Each night at its own rate (#209): one price a unit when they are all the same
    const groups = stop.priceBasis === 'night' && stop.guestPricePesewas != null
      ? nightGroups(stop.guestPricePesewas, stop.rates, Array.from({ length: stayNights }, (_, n) => addDaysIso(date, n)))
      : null
    const unitPrice = groups ? (groups.length === 1 ? groups[0]!.unitPricePesewas : null) : stop.guestPricePesewas
    const amount = stop.guestPricePesewas == null || u.units == null ? null : groups ? nightsTotal(groups) * (u.units / stayNights) : stop.guestPricePesewas * u.units
    const need = minNights ? minNightsOn(stop, date) : null
    const note = !stop.priceBasis ? 'Not open for booking yet' : need ? (need.peak ? `At least ${need.nights} nights for ${need.peak}` : need.byDay ? `At least ${need.nights} nights when you arrive on a ${WEEKDAY[weekday(date)]}` : `At least ${need.nights} nights`) : stop.guestPricePesewas == null ? stop.priceNote ?? 'Price to confirm with the partner' : u.note
    return {
      kind: stop.kind ?? null,
      product: stop.product,
      label: stop.label,
      units: u.units,
      unitLabel: u.unitLabel,
      unitPricePesewas: unitPrice,
      amountPesewas: amount,
      availability: stop.bookingMode === 'on_request' && a.availability === 'open' ? 'on_request' : a.availability,
      startTimes: a.startTimes,
      ...placesOf(a),
      note,
      day,
      date,
      minNights,
      ...(groups && (groups.length > 1 || groups[0]!.rate !== 'weekday') ? { nightRates: groups } : {})
    }
  })
  const pricedTotalPesewas = lines.reduce((n, l) => n + (l.amountPesewas ?? 0), 0)
  const complete = lines.length > 0 && lines.every(l => l.amountPesewas != null)
  // The deposit and balance follow what the guest pays, after any offer code
  const { discountPesewas, totalPesewas: after } = moneyOff(pricedTotalPesewas, complete ? { code: input.discountPesewas } : {})
  const totalPesewas = complete ? after : null
  const pay = splitPayment(totalPesewas, input)
  return {
    date: input.date,
    guests,
    nights,
    lines,
    pricedTotalPesewas,
    discountPesewas,
    totalPesewas,
    perPersonPesewas: totalPesewas == null ? null : Math.ceil(totalPesewas / guests),
    ...pay,
    bookable: lines.every(l => l.availability !== 'closed' && l.availability !== 'full' && l.availability !== 'too_short')
  }
}

/**
 * What may come off a day's price, in the order it does (#1100, D493): the one
 * list. `code`: an offer code, a friend's, an affiliate's link or a founding
 * guest's invitation, before anyone pays. `organiser_reward`: the organiser's
 * place, once enough of a shared plan's people have paid their own share.
 */
export const MONEY_OFF = ['code', 'organiser_reward'] as const
export type MoneyOff = typeof MONEY_OFF[number]

/** A price after everything that comes off it: whole pesewas, each at most what the ones before it left */
export function moneyOff(pricedPesewas: number, off: Partial<Record<MoneyOff, number | null>>): { off: Record<MoneyOff, number>, discountPesewas: number, totalPesewas: number } {
  let left = pricedPesewas
  const took = Object.fromEntries(MONEY_OFF.map((kind) => {
    const n = Math.min(left, Math.max(0, Math.floor(off[kind] ?? 0)))
    left -= n
    return [kind, n]
  })) as Record<MoneyOff, number>
  return { off: took, discountPesewas: pricedPesewas - left, totalPesewas: left }
}

/**
 * Deposit, balance and the balance's date (#32, D57). The deposit is the
 * policy's percent of the total, rounded up to the pesewa; the balance is
 * due `balanceDaysBefore` days before the date. With no balance days, a 100%
 * deposit, or a due date that is today or already past (booking inside the
 * window), the whole total is paid at booking.
 */
export function splitPayment(totalPesewas: number | null, input: Pick<QuoteInput, 'date' | 'depositPercent' | 'balanceDaysBefore' | 'today'>): { depositPesewas: number | null, balancePesewas: number | null, balanceDueDate: string | null } {
  if (totalPesewas == null) return { depositPesewas: null, balancePesewas: null, balanceDueDate: null }
  const pct = Math.min(100, Math.max(0, input.depositPercent))
  const days = input.balanceDaysBefore
  const due = days != null && days >= 0 ? addDaysIso(input.date, -days) : null
  const today = input.today ?? new Date().toISOString().slice(0, 10)
  if (pct >= 100 || !due || due <= today) return { depositPesewas: totalPesewas, balancePesewas: 0, balanceDueDate: null }
  const deposit = Math.ceil(totalPesewas * pct / 100)
  return { depositPesewas: deposit, balancePesewas: totalPesewas - deposit, balanceDueDate: due }
}

/**
 * Rooms free on every night of a stay from `date` (#207): the lowest across
 * the nights of its capacity less what's taken (#274), 0 if any night is
 * closed, and Infinity for a stay with no schedule (it confirms on request).
 */
export function roomsFree(stop: Pick<QuoteStop, 'rules' | 'exceptions' | 'taken'>, date: string, nights: number): number {
  if (!stop.rules.length) return Number.POSITIVE_INFINITY
  let free = Number.POSITIVE_INFINITY
  for (let n = 0; n < Math.max(1, nights); n++) {
    const d = addDaysIso(date, n)
    const ex = stop.exceptions.find(e => e.onDate === d)
    if (ex?.closed) return 0
    const rules = stop.rules.filter(r => r.daysOfWeek.includes(weekday(d)) && r.validFrom <= d && (!r.validTo || r.validTo >= d))
    if (!rules.length) return 0
    free = Math.min(free, Math.max(0, (ex?.capacity ?? Math.max(...rules.map(r => r.capacityPerSlot))) - (stop.taken?.[d] ?? 0)))
  }
  return free
}

/**
 * The fewest nights a stay takes for an arrival on `date` (#215): its own
 * minimum, or the rule's for that weekday when that is more, or the peak
 * dates' when that is more again (#209). `byDay` says the arrival day set it
 * and `peak` names the peak dates that did, so the guest is told why.
 */
export function minNightsOn(stop: Pick<QuoteStop, 'rules' | 'minNights' | 'rates'>, date: string): { nights: number, byDay: boolean, peak?: string } {
  const own = Math.max(1, stop.minNights ?? 1)
  const rules = stop.rules.filter(r => r.daysOfWeek.includes(weekday(date)) && r.validFrom <= date && (!r.validTo || r.validTo >= date))
  const byRule = Math.max(0, ...rules.map(r => r.minNights ?? 0))
  const peak = stop.rates?.peakMinNights ? peakOn(stop.rates, date) : null
  if (peak && stop.rates!.peakMinNights! > Math.max(own, byRule)) return { nights: stop.rates!.peakMinNights!, byDay: false, peak: peak.name }
  return byRule > own ? { nights: byRule, byDay: true } : { nights: own, byDay: false }
}
