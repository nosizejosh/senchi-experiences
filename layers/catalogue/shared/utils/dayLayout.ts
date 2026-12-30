/**
 * The day against the sky (#111, D40): turns an occasion's stops into a
 * suggested timeline, so the planner can show each stop at its hour, the
 * drives between, free time and the time home. Pure and unit-tested
 * (tests/unit/catalogue/day-layout.test.ts). Times are suggestions; each
 * partner confirms theirs, and a schedule's start times win when known.
 *
 * Rules:
 * - A transfer from Accra means a day from Accra: pick-up at 07:00 (or the
 *   departure the booking holds, #566), then the travel estimate to the day's
 *   first stop with a place, each way (`driveByRoad()`, #1270, D470: about 1 h 50 to
 *   Senchi), or System → Planner's own minutes when none has one, and the drive back no earlier
 *   than 17:00, leaving any spare hour as free time before it.
 * - Experiences and day passes follow each other with 15 minutes between,
 *   starting on the half hour, or at the stop's first scheduled start time
 *   at or after that.
 * - Meals: lunch no earlier than 12:00, dinner (named so) no earlier than 18:30.
 * - Dinner (unless the guest moved it) comes after the day's other stops.
 * - Add-ons (a cake, a set-up) and other transport (to a venue) sit with the
 *   stop before them, at its time, and take no time; transport with a held
 *   departure sits at that time instead (#566).
 * - A stop laid out after its last scheduled start says so.
 * - A stay ends the first day (check-in from 14:00); units put together for a
 *   group (#207) check in at the same time; then the nights, and the
 *   day you leave: check-out at 11:00 (until lodges give their own) and, with a
 *   return transfer, the drive home that day (#173).
 * - Days (#201): on a trip with nights a stop can sit on any day, 0 (arrival)
 *   to `nights` (the day you leave). With two or more nights, or anything
 *   after the first day, each day shows: days in between start at 09:00
 *   after breakfast and an empty one is a free day to fill; the day you leave
 *   starts after check-out, and with a transfer the drive home follows its
 *   last stop.
 * - Airport pick-ups (#540, D262): each arrival is its own stop at its
 *   landing time. The first day's arrivals open the day, earliest first; each
 *   arrival's car leaves after the partner's wait (System → Planner's when
 *   not set) and drives for the travel estimate to the day's first stop with
 *   a place (D182), or the setting (1 h 50) when none has one; the day goes on
 *   once the last car is in. An arrival on a later day sits at its landing
 *   time on that day.
 * - Airport drop-offs (#644, D298): each departure is its own stop at the
 *   time its car leaves: the flight, less the partner's time at the airport
 *   (System → Planner's when not set) and the drive from the day's last stop
 *   with a place, else the stay. A departure on the trip's last day ends it
 *   at the airport, in place of the drive home; a stop still running when the
 *   last car of its day leaves says so. One with no time yet follows the day.
 *
 * Every time and length above is a setting in System → Planner (#661, D267,
 * D275), passed as `opts.rules` (and the road's, `opts.road`; the airport's
 * wait, `opts.airportWait`); without them, the defaults, which are the values
 * named here. A booking lays out with the rules it was made under.
 */
import { START_PLACES, shownMinutes, travelMinutes, travelWords } from './nearYou'
import { carToAirport } from './pickup'
import { DAY_DEFAULTS, PICKUP_DEFAULTS, ROAD_DEFAULTS, type DayRules, type RoadRules } from './plannerDefaults'

/** The planner's rules for a layout: System → Planner's, or a booking's own */
export interface LayoutOpts {
  nights?: number
  rules?: DayRules
  road?: RoadRules
  /** Minutes from landing to the car leaving when the partner doesn't say */
  airportWait?: number
  /** Minutes a drop-off gets to the airport before the flight when the partner doesn't say (#644) */
  airportLead?: number
  /** The town the drive from Accra goes to, for its words (#1270) */
  driveTo?: string | null
}

export type StopKind = 'experience' | 'meal' | 'day_pass' | 'stay_night' | 'transfer' | 'add_on'

export interface LayoutStop {
  product: string
  label: string
  kind: StopKind | null
  durationMinutes: number | null
  /** 'HH:MM' start times from the schedule, if any */
  startTimes?: string[]
  /** Its departures that day without room for the group, and those of them that are sold out (#734): never picked, and said when the guest picks one */
  fullTimes?: string[]
  soldOutTimes?: string[]
  /** 'HH:MM' the guest chose by dragging or nudging (shape it, D40) */
  at?: string
  /** Which day of a trip with nights: 0 is the arrival day (#201) */
  day?: number
  /** Where it happens, for the drive from the airport (#540) */
  place?: { lat: number, lng: number } | null
  /** An airport pick-up's arrivals (#540, D262): each its own stop at its landing time ('' until set) */
  arrivals?: Array<{ at: string, day?: number, /** shares cars with the arrivals of the same number (#737) */ ride?: number, /** a booked departure: when its car leaves, on `day` */ carAt?: string, /** and its flight is the next day's */ nextDay?: boolean }>
  /** An airport drop-off (#644): its arrivals are departures, `at` when the flight leaves on its own day */
  out?: boolean
  /** A drop-off: the partner's minutes at the airport before the flight; System → Planner's when not said */
  leadMinutes?: number | null
  /** Set by the layout, from a booked departure */
  carAt?: string
  nextDay?: boolean
  /** Set by the layout: the ride it shares (#737) */
  ride?: number
  /** Set by the layout: which arrival this stop is */
  arrival?: number
  /** An airport pick-up: the partner's minutes from landing to the car leaving (#540, D262); System → Planner's when not said */
  waitMinutes?: number | null
}

export type LayoutItem =
  | {
    type: 'stop', product: string, label: string, kind: StopKind | null, start: string, end: string | null
    /** The guest chose this time */
    pinned?: boolean
    /** Why this time doesn't work, in the guide's words; null when it does */
    clash?: string | null
    /** The time I'd suggest at this place in the day */
    suggested?: string
    /** The day of the trip it's on (#201) */
    day: number
    /** An airport pick-up's arrival, 0 first (#540), or a drop-off's departure (#644) */
    arrival?: number
    /** A departure: it starts when the car leaves */
    out?: true
  }
  | { type: 'travel', label: string, start: string, minutes: number }
  | { type: 'gap', start: string, minutes: number, /** the stop before it */ after: string | null, /** the day it's on */ day: number }
  | { type: 'end', label: string, at: string, /** a warning about the end of the day, e.g. home very late */ note?: string | null }
  /** The night (or nights) at the stay, after check-in (#173) */
  | { type: 'night', label: string, at: string, nights: number }
  /** A new day of the trip: 0 is the first day, so the departure day is `nights` (#173) */
  | { type: 'day', day: number }


export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}
export const toClock = (minutes: number) => {
  const m = Math.max(0, Math.round(minutes)) % (24 * 60)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
/** "About 1 h 50", as every other time by road is said; a setting that isn't in tens is said to the minute */
const aboutWords = (m: number) => shownMinutes(m) === m ? travelWords(m).replace(/^a/, 'A') : `About ${m} minutes`
const upToHalfHour = (m: number) => Math.ceil(m / 30) * 30

/** A stop's length when the product doesn't give one: experiences, meals and day passes by the rules; the rest take none */
const lengthOf = (kind: StopKind | null, R: DayRules) => kind === 'experience' || kind == null ? R.experienceMinutes : kind === 'meal' ? R.mealMinutes : kind === 'day_pass' ? R.dayPassMinutes : 0
const isDinner = (s: LayoutStop) => /dinner|supper/i.test(`${s.product} ${s.label}`)

/**
 * A stop whose product is not published yet has no kind from the
 * catalogue; read it from the product slug and the label so the day keeps
 * its shape (pick-up first, lunch at lunchtime) before partners go live.
 */
export function guessKind(product: string, label: string): StopKind | null {
  const text = `${product} ${label}`.toLowerCase()
  // Order matters: "nights with breakfast" is a stay and "day pass with lunch" a day pass, not meals (#164)
  if (/transfer|transport|pick-?up|shuttle|\bdriver?\b/.test(text)) return 'transfer'
  if (/\bnights?\b|\brooms?\b|\bstay\b|\blodge\b|\bflat\b|\bstudio\b|check-?in/.test(text)) return 'stay_night'
  if (/day[- ]pass/.test(text)) return 'day_pass'
  if (/lunch|dinner|breakfast|brunch|meal|supper/.test(text)) return 'meal'
  return null
}

const landsAt = (s: LayoutStop, R: DayRules) => s.at ? toMinutes(s.at) : R.landsByDefault

/** Only a transfer from Accra shapes the day as pick-up, drive and home (#166) */
const fromAccra = (s: LayoutStop) => s.kind === 'transfer' && /accra/i.test(`${s.product} ${s.label}`)

const AIRPORT = START_PLACES.find(p => p.airport)!

/** One stop per arrival for an airport pick-up (#540): each at its landing time, on its own day */
export function expandArrivals(input: LayoutStop[]): LayoutStop[] {
  return input.flatMap((s): LayoutStop | LayoutStop[] => {
    if (!s.arrivals?.length) return s
    const { arrivals, ...rest } = s
    return arrivals.map((a, i) => ({ ...rest, kind: 'transfer' as const, arrival: i, at: a.at || undefined, day: a.day ?? s.day, ...(a.carAt ? { carAt: a.carAt, nextDay: a.nextDay } : {}), ...(a.ride != null ? { ride: a.ride } : {}) }))
  })
}

const ACCRA = START_PLACES.find(p => p.slug === 'accra')!

/**
 * The rules with the drive from Accra as the site says it everywhere else
 * (#1270, D470): the travel estimate to the first day's first stop with a
 * place, else to the stay. A day with nothing on the map keeps System →
 * Planner's own minutes. Called where a plan is laid out and once when it is
 * booked, so a booking keeps the drive it was made with (D267, D275).
 */
export function driveByRoad(R: DayRules, stops: LayoutStop[], road: RoadRules): DayRules {
  const first = driveStop(stops)
  // A stop in Accra itself is still a drive across town
  return first?.place ? { ...R, driveMinutes: Math.max(15, shownMinutes(travelMinutes(ACCRA, first.place, road))) } : R
}

/** The stop the drive from Accra goes to: the page names its town, so the time and the name are always one place's */
export function driveStop(stops: LayoutStop[]): LayoutStop | null {
  const placed = stops.map(s => s.kind ? s : { ...s, kind: guessKind(s.product, s.label) }).filter(s => s.place && !s.out && s.kind !== 'transfer' && s.kind !== 'add_on')
  return placed.filter(s => s.kind !== 'stay_night' && !s.day).sort((a, b) => Number(isDinner(a)) - Number(isDinner(b)))[0] ?? placed.find(s => s.kind === 'stay_night') ?? null
}

/**
 * Minutes from where a day ends to the airport, as the guest reads them
 * (#644): the day's last stop with a place (dinner closes it), else the stay,
 * else about 90. The server works a booking's car out with this too.
 */
export function driveToAirport(stops: LayoutStop[], day: number, R: DayRules, road: RoadRules): number {
  const typed = stops.map(s => s.kind ? s : { ...s, kind: guessKind(s.product, s.label) }).filter(s => s.place && !s.out && s.kind !== 'transfer' && s.kind !== 'add_on')
  const on = typed.filter(s => s.kind !== 'stay_night' && (s.day ?? 0) === day)
  const last = on.filter(s => s.kind === 'meal' && isDinner(s)).at(-1) ?? on.at(-1) ?? typed.find(s => s.kind === 'stay_night') ?? typed.at(-1)
  return last?.place ? shownMinutes(travelMinutes(last.place, AIRPORT, road)) : R.driveMinutes
}

/**
 * The car for a flight home (#644): which day of the trip and when it leaves,
 * and its drive, from where that day ends. The layout, the planner's prices
 * and a booking's line all use this, so the three never disagree.
 */
export function carHome(stops: LayoutStop[], flight: { at: string, day: number }, lead: number, lastDay: number, R: DayRules = DAY_DEFAULTS, road: RoadRules = ROAD_DEFAULTS): { day: number, at: string, minutes: number, drive: number } {
  const from = (day: number) => {
    const drive = driveToAirport(stops, Math.min(Math.max(0, day), lastDay), R, road)
    return { ...carToAirport(flight, lead, drive), drive }
  }
  const car = from(flight.day)
  // The evening before: from where that day ends instead
  return car.day < flight.day ? { ...from(car.day), day: car.day } : car
}

export function layoutDay(input: LayoutStop[], opts: LayoutOpts = {}): LayoutItem[] {
  const items: LayoutItem[] = []
  if (!input.length) return items
  const R = opts.rules ?? DAY_DEFAULTS
  const buffer = R.buffer
  const every = expandArrivals(input).map(s => s.kind ? s : { ...s, kind: guessKind(s.product, s.label) })
  const all = every.filter(s => !(s.out && s.arrival != null))
  const hasNights = all.some(s => s.kind === 'stay_night')
  // The first day's arrivals open the day, earliest first (#540)
  // Timed arrivals earliest first; one with no time yet waits after them, in the order added, until the guest says
  const firstDay = all.filter(s => s.arrival != null && (!hasNights || (s.day ?? 0) === 0))
  const landing = [...firstDay.filter(s => s.at).sort((a, b) => landsAt(a, R) - landsAt(b, R)), ...firstDay.filter(s => !s.at)]
  const stops = landing.length ? all.filter(s => !landing.includes(s)) : all
  const transfer = landing.length ? undefined : stops.find(fromAccra)
  // Where the group sets off from; the transfer's own words for now, the guest's pick-up point once booking asks for it
  const origin = transfer ? (`${transfer.label}`.match(/\bfrom ([A-Z][\w'-]+)/)?.[1] ?? 'Accra') : null
  const stays = stops.filter(s => s.kind === 'stay_night')
  const stay = stays[0]
  // Dinner closes the day unless the guest moved it (#165); other transport sits with the day's stops (#166)
  const daytime = stops.filter(s => s !== transfer && s.kind !== 'stay_night')
  const lastly = (s: LayoutStop) => !s.at && s.kind === 'meal' && isDinner(s)
  daytime.sort((a, b) => Number(lastly(a)) - Number(lastly(b)))
  let cursor = transfer ? R.pickup : R.dayStart
  // The flights home (#644): when each car leaves, on which day of the trip
  const lastDay = stay ? Math.max(1, Math.round(opts.nights ?? 1)) : 0
  const flying = every.filter(s => s.out && s.arrival != null).map((s) => {
    const day = Math.max(0, Math.floor(s.day ?? lastDay))
    const road = opts.road ?? ROAD_DEFAULTS
    const car = s.carAt ? { day, minutes: toMinutes(s.carAt), drive: driveToAirport(input, Math.min(day, lastDay), R, road) } : s.at ? carHome(input, { at: s.at, day }, s.leadMinutes ?? opts.airportLead ?? PICKUP_DEFAULTS.leadMinutes, lastDay, R, road) : null
    return { s, drive: car?.drive ?? driveToAirport(input, Math.min(day, lastDay), R, road), day: Math.min(Math.max(0, car?.day ?? day), lastDay), // One whose car would leave outside the trip has no time here: its card says why
      leave: car && car.day >= 0 && car.day <= lastDay ? car.minutes : null, nextDay: s.carAt ? !!s.nextDay : !!car && car.day < day }
  })
  /** The cars to the airport that leave on a day, after its stops, which ended at `done`; when the last one gets there, or null with none */
  const toAirport = (day: number, done: number, after: string | null): { at: number, words: string } | null => {
    const cars = flying.filter(f => f.day === day).sort((a, b) => (a.leave ?? Infinity) - (b.leave ?? Infinity))
    if (!cars.length) return null
    const lastCar = cars.filter(f => f.leave != null).at(-1)
    // Whoever isn't flying yet can carry on, so a stop is measured against the day's last car
    if (lastCar) for (const i of items) if (i.type === 'stop' && i.day === day && i.end && !i.clash && toMinutes(i.start) + (toMinutes(i.end) - toMinutes(i.start) + 1440) % 1440 > lastCar.leave!) i.clash = `The car to the airport leaves at ${toClock(lastCar.leave!)} for the ${lastCar.s.at} flight. Move this earlier, or take it out.`
    let at = done
    let there = 0
    cars.forEach((f, n) => {
      const leave = f.leave ?? upToHalfHour(at)
      if (n === 0 && leave - done >= R.gapAtLeast) items.push({ type: 'gap', start: toClock(done), minutes: leave - done, after, day })
      items.push({ type: 'stop', product: f.s.product, label: f.s.label, kind: 'transfer', start: toClock(leave), end: null, day, arrival: f.s.arrival, out: true })
      const words = travelWords(f.drive)
      items.push({ type: 'travel', label: `${words.charAt(0).toUpperCase()}${words.slice(1)} by road to the airport`, start: toClock(leave), minutes: f.drive })
      at = Math.max(at, leave + f.drive)
      there = Math.max(there, leave + f.drive)
    })
    const end = cars.at(-1)!
    return { at: there, words: end.s.at && end.leave != null ? `At the airport for the ${end.s.at} flight${end.nextDay ? ' the next morning' : ''}` : 'At the airport' }
  }

  if (landing.length) {
    // To the day's first stop with a place, else the stay's; as the guest reads it ("about 1 h 50"), so the times after it add up
    const to = [...daytime.filter(s => !s.day && s.kind !== 'add_on' && s.kind !== 'transfer'), ...stops.filter(s => s.kind === 'stay_night')].find(s => s.place)?.place
    const drive = to ? shownMinutes(travelMinutes(AIRPORT, to, opts.road ?? ROAD_DEFAULTS)) : R.driveMinutes
    const words = travelWords(drive)
    const timed = landing.some(s => s.at)
    let shown = R.landsByDefault
    let arrive = 0
    landing.forEach((s, i) => {
      // An arrival with no time yet sits with the one before it, and goes in its car until the guest says
      shown = s.at ? landsAt(s, R) : shown
      items.push({ type: 'stop', product: s.product, label: s.label, kind: 'transfer', start: toClock(shown), end: null, day: 0, arrival: s.arrival })
      // Each arrival with a time has its own car: it leaves after the partner's wait and drives on (while none has a time, the last one does)
      // Flights sharing cars (#737) drive on once, after the last of them lands
      if (s.ride != null && landing.slice(i + 1).some(x => x.product === s.product && x.ride === s.ride)) return
      if (s.at || (!timed && i === landing.length - 1)) {
        const leave = shown + (s.waitMinutes ?? opts.airportWait ?? PICKUP_DEFAULTS.waitMinutes)
        items.push({ type: 'travel', label: `${words.charAt(0).toUpperCase()}${words.slice(1)} by road from the airport`, start: toClock(leave), minutes: drive })
        arrive = Math.max(arrive, leave + drive)
      }
    })
    // The day goes on once everyone landing that day is there
    cursor = arrive + buffer
  }
  else if (transfer) {
    // The departure the booking holds wins over the layout's 07:00 (#566)
    const pickup = transfer.at ? toMinutes(transfer.at) : R.pickup
    items.push({ type: 'stop', product: transfer.product, label: transfer.label, kind: 'transfer', start: toClock(pickup), end: null, day: 0 })
    items.push({ type: 'travel', label: `${aboutWords(R.driveMinutes)} ${opts.driveTo ? `to ${opts.driveTo}` : 'on the Akosombo road'}`, start: toClock(pickup), minutes: R.driveMinutes })
    cursor = pickup + R.driveMinutes + buffer
  }

  const nights = stay ? Math.max(1, Math.round(opts.nights ?? 1)) : 0
  const dayOf = (s: LayoutStop) => stay ? Math.min(Math.max(0, Math.floor(s.day ?? 0)), nights) : 0
  // After a flight, a stop pushed into the night says so (#540)
  // Only once the guest has said when the flight lands: until then midday is a placeholder
  const landed = landing.some(s => s.at) ? { at: Math.max(...landing.filter(s => s.at).map(s => landsAt(s, R))), later: !!stay } : null
  const first = runDay(items, daytime.filter(s => dayOf(s) === 0), cursor, 0, transfer || landing.length ? `You arrive at about ${toClock(cursor - buffer)}` : null, landed, R)
  cursor = first.cursor
  const prev = first.prev

  if (stay) {
    const checkIn = Math.max(cursor, R.checkIn)
    for (const s of stays) items.push({ type: 'stop', product: s.product, label: s.label, kind: 'stay_night', start: toClock(checkIn), end: null, day: 0 })
    toAirport(0, checkIn, null)
    const later = daytime.filter(s => dayOf(s) > 0)
    // One night with nothing on the next day stays compact; two or more show each day, free days included, to fill (#201)
    if (!later.length && nights < 2 && !flying.some(f => f.day > 0)) {
      items.push({ type: 'night', label: nights === 1 ? 'The night' : `${nights} nights`, at: toClock(checkIn), nights })
      // The day you leave: check out, and the drive home if the transfer is a return one (#173)
      items.push({ type: 'day', day: nights })
      if (transfer) {
        items.push({ type: 'travel', label: `Check out and drive back to ${origin}`, start: toClock(R.checkOut), minutes: R.driveMinutes })
        items.push({ type: 'end', label: `Home in ${origin}`, at: toClock(R.checkOut + R.driveMinutes) })
      }
      else items.push({ type: 'end', label: 'Check out', at: toClock(R.checkOut) })
      return items
    }
    // Day by day (#201): each night, then the next day's stops
    items.push({ type: 'night', label: 'The night', at: toClock(checkIn), nights: 1 })
    for (let d = 1; d < nights; d++) {
      items.push({ type: 'day', day: d })
      const list = daytime.filter(s => dayOf(s) === d)
      const ran = list.length ? runDay(items, list, R.afterBreakfast, d, null, null, R) : null
      if (toAirport(d, ran ? ran.cursor - buffer : R.afterBreakfast, ran?.prev?.product ?? null) || ran) { /* the day is laid out */ }
      else items.push({ type: 'gap', start: toClock(R.afterBreakfast), minutes: R.freeDayUntil - R.afterBreakfast, after: null, day: d })
      items.push({ type: 'night', label: 'Another night', at: toClock(R.freeDayUntil), nights: 1 })
    }
    items.push({ type: 'day', day: nights })
    const leaving = daytime.filter(s => dayOf(s) === nights)
    if (!leaving.length) {
      if (flying.some(f => f.day === nights)) {
        items.push({ type: 'travel', label: 'Check out', start: toClock(R.checkOut), minutes: 0 })
        const there = toAirport(nights, R.checkOut, null)!
        items.push({ type: 'end', label: there.words, at: toClock(there.at) })
      }
      else if (transfer) {
        items.push({ type: 'travel', label: `Check out and drive back to ${origin}`, start: toClock(R.checkOut), minutes: R.driveMinutes })
        items.push({ type: 'end', label: `Home in ${origin}`, at: toClock(R.checkOut + R.driveMinutes) })
      }
      else items.push({ type: 'end', label: 'Check out', at: toClock(R.checkOut) })
      return items
    }
    items.push({ type: 'travel', label: 'Check out', start: toClock(R.checkOut), minutes: 0 })
    const last = runDay(items, leaving, R.checkOut + buffer, nights, `You check out at ${toClock(R.checkOut)}`, null, R)
    const done = last.cursor - buffer
    const there = toAirport(nights, done, last.prev?.product ?? null)
    if (there) items.push({ type: 'end', label: there.words, at: toClock(there.at) })
    else if (transfer) {
      const leave = upToHalfHour(done)
      items.push({ type: 'travel', label: `Drive back to ${origin}`, start: toClock(leave), minutes: R.driveMinutes })
      const home = leave + R.driveMinutes
      items.push({ type: 'end', label: `Home in ${origin}`, at: toClock(home), note: home > R.homeLate ? `That gets you home at ${toClock(home)}. I'd start earlier or drop a stop.` : null })
    }
    else items.push({ type: 'end', label: 'The end of your trip', at: toClock(done) })
    return items
  }

  const there = toAirport(0, cursor - buffer, prev?.product ?? null)
  if (there) items.push({ type: 'end', label: there.words, at: toClock(there.at) })
  else if (transfer) {
    const leave = Math.max(upToHalfHour(cursor - buffer), R.returnNotBefore)
    const free = leave - (cursor - buffer)
    if (free >= R.gapAtLeast) items.push({ type: 'gap', start: toClock(cursor - buffer), minutes: free, after: prev?.product ?? null, day: 0 })
    items.push({ type: 'travel', label: `Drive back to ${origin}`, start: toClock(leave), minutes: R.driveMinutes })
    const home = leave + R.driveMinutes
    items.push({ type: 'end', label: `Home in ${origin}`, at: toClock(home), note: home > R.homeLate ? `That gets you home at ${toClock(home)}. I'd start earlier or drop a stop.` : null })
  }
  else {
    // With only extras (a cake, a set-up), the day ends when they start, not before (#161)
    items.push({ type: 'end', label: 'The end of your day', at: toClock(prev ? cursor - buffer : cursor) })
  }
  return items
}

/**
 * Lays out one day's stops from `cursor` (the earliest start, buffer included)
 * into `items`, with free time between them. `before` is what to say when a
 * guest's time is before the day starts. Returns where the day got to.
 */
function runDay(items: LayoutItem[], list: LayoutStop[], start: number, day: number, before: string | null, landed: { at: number, later: boolean } | null, R: DayRules) {
  const buffer = R.buffer
  let cursor = start
  let prev: { product: string, label: string, start: number, end: number } | null = null
  for (const s of list) {
    if (s.kind === 'add_on' || s.kind === 'transfer') {
      // Transport with a held departure sits at it (#566); otherwise with the stop before
      const at = s.kind === 'transfer' && s.at ? toMinutes(s.at) : s.arrival != null ? R.landsByDefault : (prev?.start ?? cursor)
      items.push({ type: 'stop', product: s.product, label: s.label, kind: s.kind, start: toClock(at), end: null, day, ...(s.arrival != null ? { arrival: s.arrival } : {}) })
      continue
    }
    let earliest = upToHalfHour(cursor)
    if (s.kind === 'meal') earliest = Math.max(earliest, isDinner(s) ? R.dinnerFrom : R.lunchFrom)
    const scheduled = (s.startTimes ?? []).map(toMinutes).sort((x, y) => x - y).find(t => t >= earliest)
    if (scheduled != null) earliest = scheduled
    const at = s.at ? toMinutes(s.at) : earliest
    const minutes = s.durationMinutes ?? lengthOf(s.kind, R)
    if (prev && at - prev.end >= R.gapAtLeast) items.push({ type: 'gap', start: toClock(prev.end), minutes: at - prev.end, after: prev.product, day })
    items.push({
      type: 'stop', product: s.product, label: s.label, kind: s.kind, start: toClock(at), end: toClock(at + minutes),
      pinned: !!s.at,
      clash: (s.at ? clashFor(s, at, cursor, prev, before, R) : missedLastStart(s, earliest, scheduled)) ?? (landed ? afterFlight(s, at, minutes, landed, R) : null),
      suggested: toClock(earliest),
      day
    })
    prev = { product: s.product, label: s.label, start: at, end: at + minutes }
    cursor = Math.max(cursor, at + minutes + buffer)
  }
  return { cursor, prev }
}

/** Why a time the guest chose doesn't work; null when it does */
function clashFor(s: LayoutStop, start: number, cursor: number, prev: { label: string, end: number } | null, before: string | null, R: DayRules): string | null {
  if (prev && start < prev.end) return `Starts before ${prev.label.charAt(0).toLowerCase()}${prev.label.slice(1)} ends at ${toClock(prev.end)}`
  if (!prev && start < cursor - R.buffer) return before ?? `The day starts at ${toClock(cursor)}`
  if (s.kind === 'meal' && !isDinner(s) && start < R.lunchFrom) return `Lunch is served from ${toClock(R.lunchFrom)}`
  if (s.kind === 'meal' && !isDinner(s) && start > R.lunchLastStart) return `Lunch is usually served until ${toClock(R.lunchLastStart + 30)}; I'd check with the kitchen`
  if (s.kind === 'meal' && isDinner(s) && start < R.dinnerFrom) return `Dinner is served from ${toClock(R.dinnerFrom)}`
  const times = s.startTimes ?? []
  const gone = fullWords(s, toClock(start))
  if (gone) return `The ${toClock(start)} ${gone}${times.length ? `; there's room at ${listTimes(times)}` : ''}`
  if (times.length && !times.includes(toClock(start))) return `This starts at ${listTimes(times)} only`
  return null
}
/** Why a departure can't take the group (#734): "is sold out", or some places but too few; null when it can */
const fullWords = (s: LayoutStop, at: string) => s.soldOutTimes?.includes(at) ? 'is sold out' : s.fullTimes?.includes(at) ? 'has too few places left for all of you' : null
/** A stop a flight pushes too late (#540): into the night, or a lunch at dinnertime */
function afterFlight(s: LayoutStop, at: number, minutes: number, landed: { at: number, later: boolean }, R: DayRules): string | null {
  const fix = `${landed.later ? 'Put it on another day' : 'Take it out'}, or pick an earlier flight.`
  if (s.kind === 'meal' && !isDinner(s) && at > R.lunchLastStart) return `Your flight lands at ${toClock(landed.at)}, so lunch would be at ${toClock(at)}. ${fix}`
  if (at + minutes > R.tooLate) return `Your flight lands at ${toClock(landed.at)}, so this would run from ${toClock(at)} to ${toClock(at + minutes)}. ${fix}`
  return null
}

/** Laid out after its last start time: the day before it runs too long */
function missedLastStart(s: LayoutStop, earliest: number, scheduled: number | undefined): string | null {
  const times = (s.startTimes ?? []).map(toMinutes).sort((x, y) => x - y)
  if (!times.length || scheduled != null || earliest <= times.at(-1)!) return null
  const last = toClock(times.at(-1)!)
  const later = [...new Set([...(s.soldOutTimes ?? []), ...(s.fullTimes ?? [])])].sort().find(t => toMinutes(t) >= earliest)
  return later ? `The ${later} ${fullWords(s, later)}, and the stops before run past the ${last}` : `The last start that day is ${last}; the stops before run past it`
}
const listTimes = (t: string[]) => t.length === 1 ? t[0]! : `${t.slice(0, -1).join(', ')} or ${t.at(-1)}`

const STRUCTURAL = (k: StopKind | null) => k === 'transfer' || k === 'stay_night'

/**
 * Move a stop to a new start time (drag or nudge): it takes its place in
 * the order by that time and keeps the time as the guest's choice. Other
 * stops keep theirs; unpinned stops after it flow on from it.
 */
export function moveStop(stops: LayoutStop[], product: string, at: string, opts: LayoutOpts = {}): LayoutStop[] {
  const moving = stops.find(s => s.product === product)
  if (!moving) return stops
  const starts = new Map<string, number>()
  for (const i of layoutDay(stops, opts)) if (i.type === 'stop') starts.set(i.product, toMinutes(i.start))
  const t = toMinutes(at)
  const rest = stops.filter(s => s.product !== product)
  // Only stops on the same day decide its place (#201)
  const day = moving.day ?? 0
  const before = rest.findIndex(s => (s.day ?? 0) === day && !STRUCTURAL(s.kind ?? guessKind(s.product, s.label)) && (starts.get(s.product) ?? 0) > t)
  const moved = { ...moving, at: toClock(t) }
  if (before === -1) return [...rest, moved]
  return [...rest.slice(0, before), moved, ...rest.slice(before)]
}

/** Earlier or later by half an hour from where the stop is now */
export function nudgeStop(stops: LayoutStop[], product: string, minutes: number, opts: LayoutOpts = {}): LayoutStop[] {
  const item = layoutDay(stops, opts).find(i => i.type === 'stop' && i.product === product)
  if (!item || item.type !== 'stop') return stops
  return moveStop(stops, product, toClock(Math.min(Math.max(toMinutes(item.start) + minutes, 6 * 60), 22 * 60)), opts)
}

/** Put a new stop straight after another (or at the start), at a chosen time if given */
export function insertStop(stops: LayoutStop[], stop: LayoutStop, after: string | null): LayoutStop[] {
  const rest = stops.filter(s => s.product !== stop.product)
  const i = after ? rest.findIndex(s => s.product === after) : -1
  if (i === -1) {
    const first = rest.findIndex(s => !STRUCTURAL(s.kind ?? guessKind(s.product, s.label)))
    return first === -1 ? [...rest, stop] : [...rest.slice(0, first), stop, ...rest.slice(first)]
  }
  return [...rest.slice(0, i + 1), stop, ...rest.slice(i + 1)]
}

/** Put a stop on another day of the trip (#201): it loses any time the guest set, and joins the end of that day */
export function moveToDay(stops: LayoutStop[], product: string, day: number): LayoutStop[] {
  const moving = stops.find(s => s.product === product)
  if (!moving || (moving.day ?? 0) === day) return stops
  const { at: _at, ...rest } = moving
  return [...stops.filter(s => s.product !== product), { ...rest, day }]
}

/** Upper half-hour of a clock time, for dropping a new stop into a gap */
export const roundUpClock = (hhmm: string) => toClock(upToHalfHour(toMinutes(hhmm)))

/* Changing a time without dragging (#187): the times to offer for a stop, and what each would do */

export interface StartPreview {
  /** Why this time doesn't work, or null */
  clash: string | null
  /** A warning about the end of the day, e.g. home very late, or null */
  late: string | null
}
export interface StartOption extends StartPreview {
  at: string
  /** The stop's time now */
  current: boolean
  /** The time I'd suggest at this place in the day */
  suggested: boolean
  /** A departure without room for the group (#734): "sold out" or "too few places" */
  full?: string
}

/** What moving a stop to `at` would do: its clash, and a late return */
export function previewStart(stops: LayoutStop[], product: string, at: string, opts: LayoutOpts = {}): StartPreview {
  const d = layoutDay(moveStop(stops, product, at, opts), opts)
  const item = d.find(i => i.type === 'stop' && i.product === product)
  const end = d.find(i => i.type === 'end')
  return { clash: item?.type === 'stop' ? item.clash ?? null : null, late: end?.type === 'end' ? end.note ?? null : null }
}

/**
 * The start times to offer for one stop: the partner's own times when it has
 * a schedule, otherwise every half hour in its window (lunch 12:00 to 15:30,
 * dinner 18:30 to 21:00, anything else 07:00 to 19:00), always including its
 * time now and my suggestion. Each says whether it would clash.
 */
export function startOptions(stops: LayoutStop[], product: string, opts: LayoutOpts = {}): StartOption[] {
  const now = layoutDay(stops, opts).find(i => i.type === 'stop' && i.product === product)
  const stop = stops.find(s => s.product === product)
  if (!now || now.type !== 'stop' || !stop) return []
  const kind = stop.kind ?? guessKind(stop.product, stop.label)
  if (kind === 'transfer' || kind === 'stay_night' || kind === 'add_on') return []
  let times: number[]
  if (stop.startTimes?.length) times = [...stop.startTimes, ...(stop.fullTimes ?? [])].map(toMinutes)
  else {
    const R = opts.rules ?? DAY_DEFAULTS
    const [from, to] = kind === 'meal' ? (isDinner(stop) ? [R.dinnerFrom, 21 * 60] : [R.lunchFrom, R.lunchLastStart]) : [7 * 60, 19 * 60]
    times = []
    for (let t = from; t <= to; t += 30) times.push(t)
  }
  const all = [...new Set([...times, toMinutes(now.start), ...(now.suggested ? [toMinutes(now.suggested)] : [])])].sort((a, b) => a - b)
  return all.map((t) => {
    const at = toClock(t)
    const full = stop.soldOutTimes?.includes(at) ? 'sold out' : stop.fullTimes?.includes(at) ? 'too few places' : null
    return { at, ...previewStart(stops, product, at, opts), current: at === now.start, suggested: at === now.suggested, ...(full ? { full } : {}) }
  })
}
