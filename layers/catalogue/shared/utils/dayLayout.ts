/**
 * The day against the sky (#111, D40): turns an occasion's stops into a
 * suggested timeline, so the planner can show each stop at its hour, the
 * drives between, free time and the time home. Pure and unit-tested
 * (tests/unit/catalogue/day-layout.test.ts). Times are suggestions; each
 * partner confirms theirs, and a schedule's start times win when known.
 *
 * Rules:
 * - A transfer from Accra means a day from Accra: pick-up at 07:00 (or the
 *   departure the booking holds, #566), about 90 minutes
 *   each way (the brief's Accra–Senchi time), and the drive back no earlier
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
 *   arrival's car leaves after the partner's wait (AIRPORT_WAIT_MINUTES when
 *   not set) and drives for the travel estimate to the day's first stop with
 *   a place (D182), or about 90 minutes when none has one; the day goes on
 *   once the last car is in. An arrival on a later day sits at its landing
 *   time on that day.
 */
import { AIRPORT_WAIT_MINUTES } from './pickup'
import { START_PLACES, shownMinutes, travelMinutes, travelWords } from './nearYou'

export type StopKind = 'experience' | 'meal' | 'day_pass' | 'stay_night' | 'transfer' | 'add_on'

export interface LayoutStop {
  product: string
  label: string
  kind: StopKind | null
  durationMinutes: number | null
  /** 'HH:MM' start times from the schedule, if any */
  startTimes?: string[]
  /** 'HH:MM' the guest chose by dragging or nudging (shape it, D40) */
  at?: string
  /** Which day of a trip with nights: 0 is the arrival day (#201) */
  day?: number
  /** Where it happens, for the drive from the airport (#540) */
  place?: { lat: number, lng: number } | null
  /** An airport pick-up's arrivals (#540, D262): each its own stop at its landing time ('' until set) */
  arrivals?: Array<{ at: string, day?: number }>
  /** Set by the layout: which arrival this stop is */
  arrival?: number
  /** An airport pick-up: the partner's minutes from landing to the car leaving (#540, D262); AIRPORT_WAIT_MINUTES when not said */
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
    /** An airport pick-up's arrival, 0 first (#540) */
    arrival?: number
  }
  | { type: 'travel', label: string, start: string, minutes: number }
  | { type: 'gap', start: string, minutes: number, /** the stop before it */ after: string | null, /** the day it's on */ day: number }
  | { type: 'end', label: string, at: string, /** a warning about the end of the day, e.g. home very late */ note?: string | null }
  /** The night (or nights) at the stay, after check-in (#173) */
  | { type: 'night', label: string, at: string, nights: number }
  /** A new day of the trip: 0 is the first day, so the departure day is `nights` (#173) */
  | { type: 'day', day: number }

export const DRIVE_MINUTES = 90
const PICKUP = 7 * 60
const RETURN_NOT_BEFORE = 17 * 60
const GAP_AT_LEAST = 45
const BUFFER = 15
/** Check-out from a partner lodge, until lodges give their own (#173) */
const CHECK_OUT = 11 * 60
/** Home in Accra after this is late enough to say so */
const HOME_LATE = 21 * 60
/** Days after the first start after breakfast (#201) */
const AFTER_BREAKFAST = 9 * 60
/** A free day at the lake runs until about here */
const FREE_DAY_UNTIL = 18 * 60
const LUNCH_FROM = 12 * 60
const LUNCH_LAST_START = 15 * 60 + 30
const DINNER_FROM = 18 * 60 + 30
/** After a flight, a stop running past this is in the night (#540) */
const TOO_LATE = 22 * 60

export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}
export const toClock = (minutes: number) => {
  const m = Math.max(0, Math.round(minutes)) % (24 * 60)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
const upToHalfHour = (m: number) => Math.ceil(m / 30) * 30

const DEFAULT_MINUTES: Record<StopKind, number> = { experience: 120, meal: 75, day_pass: 300, stay_night: 0, transfer: 0, add_on: 0 }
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

const landsAt = (s: LayoutStop) => s.at ? toMinutes(s.at) : LANDS_BY_DEFAULT

/** Only a transfer from Accra shapes the day as pick-up, drive and home (#166) */
const fromAccra = (s: LayoutStop) => s.kind === 'transfer' && /accra/i.test(`${s.product} ${s.label}`)

const AIRPORT = START_PLACES.find(p => p.airport)!
/** A landing time not given yet: midday, until the guest says */
const LANDS_BY_DEFAULT = 12 * 60

/** One stop per arrival for an airport pick-up (#540): each at its landing time, on its own day */
export function expandArrivals(input: LayoutStop[]): LayoutStop[] {
  return input.flatMap((s): LayoutStop | LayoutStop[] => {
    if (!s.arrivals?.length) return s
    const { arrivals, ...rest } = s
    return arrivals.map((a, i) => ({ ...rest, kind: 'transfer' as const, arrival: i, at: a.at || undefined, day: a.day ?? s.day }))
  })
}

export function layoutDay(input: LayoutStop[], opts: { nights?: number } = {}): LayoutItem[] {
  const items: LayoutItem[] = []
  if (!input.length) return items
  const all = expandArrivals(input).map(s => s.kind ? s : { ...s, kind: guessKind(s.product, s.label) })
  const hasNights = all.some(s => s.kind === 'stay_night')
  // The first day's arrivals open the day, earliest first (#540)
  // Timed arrivals earliest first; one with no time yet waits after them, in the order added, until the guest says
  const firstDay = all.filter(s => s.arrival != null && (!hasNights || (s.day ?? 0) === 0))
  const landing = [...firstDay.filter(s => s.at).sort((a, b) => landsAt(a) - landsAt(b)), ...firstDay.filter(s => !s.at)]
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
  let cursor = transfer ? PICKUP : 9 * 60

  if (landing.length) {
    // To the day's first stop with a place, else the stay's; as the guest reads it ("about 1 h 50"), so the times after it add up
    const to = [...daytime.filter(s => !s.day && s.kind !== 'add_on' && s.kind !== 'transfer'), ...stops.filter(s => s.kind === 'stay_night')].find(s => s.place)?.place
    const drive = to ? shownMinutes(travelMinutes(AIRPORT, to)) : DRIVE_MINUTES
    const words = travelWords(drive)
    const timed = landing.some(s => s.at)
    let shown = LANDS_BY_DEFAULT
    let arrive = 0
    landing.forEach((s, i) => {
      // An arrival with no time yet sits with the one before it, and goes in its car until the guest says
      shown = s.at ? landsAt(s) : shown
      items.push({ type: 'stop', product: s.product, label: s.label, kind: 'transfer', start: toClock(shown), end: null, day: 0, arrival: s.arrival })
      // Each arrival with a time has its own car: it leaves after the partner's wait and drives on (while none has a time, the last one does)
      if (s.at || (!timed && i === landing.length - 1)) {
        const leave = shown + (s.waitMinutes ?? AIRPORT_WAIT_MINUTES)
        items.push({ type: 'travel', label: `${words.charAt(0).toUpperCase()}${words.slice(1)} by road from the airport`, start: toClock(leave), minutes: drive })
        arrive = Math.max(arrive, leave + drive)
      }
    })
    // The day goes on once everyone landing that day is there
    cursor = arrive + BUFFER
  }
  else if (transfer) {
    // The departure the booking holds wins over the layout's 07:00 (#566)
    const pickup = transfer.at ? toMinutes(transfer.at) : PICKUP
    items.push({ type: 'stop', product: transfer.product, label: transfer.label, kind: 'transfer', start: toClock(pickup), end: null, day: 0 })
    items.push({ type: 'travel', label: 'About 90 minutes on the Akosombo road', start: toClock(pickup), minutes: DRIVE_MINUTES })
    cursor = pickup + DRIVE_MINUTES + BUFFER
  }

  const nights = stay ? Math.max(1, Math.round(opts.nights ?? 1)) : 0
  const dayOf = (s: LayoutStop) => stay ? Math.min(Math.max(0, Math.floor(s.day ?? 0)), nights) : 0
  // After a flight, a stop pushed into the night says so (#540)
  // Only once the guest has said when the flight lands: until then midday is a placeholder
  const landed = landing.some(s => s.at) ? { at: Math.max(...landing.filter(s => s.at).map(landsAt)), later: !!stay } : null
  const first = runDay(items, daytime.filter(s => dayOf(s) === 0), cursor, 0, transfer || landing.length ? `You arrive at about ${toClock(cursor - BUFFER)}` : null, landed)
  cursor = first.cursor
  const prev = first.prev

  if (stay) {
    const checkIn = Math.max(cursor, 14 * 60)
    for (const s of stays) items.push({ type: 'stop', product: s.product, label: s.label, kind: 'stay_night', start: toClock(checkIn), end: null, day: 0 })
    const later = daytime.filter(s => dayOf(s) > 0)
    // One night with nothing on the next day stays compact; two or more show each day, free days included, to fill (#201)
    if (!later.length && nights < 2) {
      items.push({ type: 'night', label: nights === 1 ? 'The night by the Volta' : `${nights} nights by the Volta`, at: toClock(checkIn), nights })
      // The day you leave: check out, and the drive home if the transfer is a return one (#173)
      items.push({ type: 'day', day: nights })
      if (transfer) {
        items.push({ type: 'travel', label: `Check out and drive back to ${origin}`, start: toClock(CHECK_OUT), minutes: DRIVE_MINUTES })
        items.push({ type: 'end', label: `Home in ${origin}`, at: toClock(CHECK_OUT + DRIVE_MINUTES) })
      }
      else items.push({ type: 'end', label: 'Check out', at: toClock(CHECK_OUT) })
      return items
    }
    // Day by day (#201): each night, then the next day's stops
    items.push({ type: 'night', label: 'The night by the Volta', at: toClock(checkIn), nights: 1 })
    for (let d = 1; d < nights; d++) {
      items.push({ type: 'day', day: d })
      const list = daytime.filter(s => dayOf(s) === d)
      if (list.length) runDay(items, list, AFTER_BREAKFAST, d, null)
      else items.push({ type: 'gap', start: toClock(AFTER_BREAKFAST), minutes: FREE_DAY_UNTIL - AFTER_BREAKFAST, after: null, day: d })
      items.push({ type: 'night', label: 'Another night by the Volta', at: toClock(FREE_DAY_UNTIL), nights: 1 })
    }
    items.push({ type: 'day', day: nights })
    const leaving = daytime.filter(s => dayOf(s) === nights)
    if (!leaving.length) {
      if (transfer) {
        items.push({ type: 'travel', label: `Check out and drive back to ${origin}`, start: toClock(CHECK_OUT), minutes: DRIVE_MINUTES })
        items.push({ type: 'end', label: `Home in ${origin}`, at: toClock(CHECK_OUT + DRIVE_MINUTES) })
      }
      else items.push({ type: 'end', label: 'Check out', at: toClock(CHECK_OUT) })
      return items
    }
    items.push({ type: 'travel', label: 'Check out', start: toClock(CHECK_OUT), minutes: 0 })
    const last = runDay(items, leaving, CHECK_OUT + BUFFER, nights, `You check out at ${toClock(CHECK_OUT)}`)
    const done = last.cursor - BUFFER
    if (transfer) {
      const leave = upToHalfHour(done)
      items.push({ type: 'travel', label: `Drive back to ${origin}`, start: toClock(leave), minutes: DRIVE_MINUTES })
      const home = leave + DRIVE_MINUTES
      items.push({ type: 'end', label: `Home in ${origin}`, at: toClock(home), note: home > HOME_LATE ? `That gets you home at ${toClock(home)}. I'd start earlier or drop a stop.` : null })
    }
    else items.push({ type: 'end', label: 'The end of your trip', at: toClock(done) })
    return items
  }

  if (transfer) {
    const leave = Math.max(upToHalfHour(cursor - BUFFER), RETURN_NOT_BEFORE)
    const free = leave - (cursor - BUFFER)
    if (free >= GAP_AT_LEAST) items.push({ type: 'gap', start: toClock(cursor - BUFFER), minutes: free, after: prev?.product ?? null, day: 0 })
    items.push({ type: 'travel', label: `Drive back to ${origin}`, start: toClock(leave), minutes: DRIVE_MINUTES })
    const home = leave + DRIVE_MINUTES
    items.push({ type: 'end', label: `Home in ${origin}`, at: toClock(home), note: home > HOME_LATE ? `That gets you home at ${toClock(home)}. I'd start earlier or drop a stop.` : null })
  }
  else {
    // With only extras (a cake, a set-up), the day ends when they start, not before (#161)
    items.push({ type: 'end', label: 'The end of your day', at: toClock(prev ? cursor - BUFFER : cursor) })
  }
  return items
}

/**
 * Lays out one day's stops from `cursor` (the earliest start, buffer included)
 * into `items`, with free time between them. `before` is what to say when a
 * guest's time is before the day starts. Returns where the day got to.
 */
function runDay(items: LayoutItem[], list: LayoutStop[], start: number, day: number, before: string | null, landed: { at: number, later: boolean } | null = null) {
  let cursor = start
  let prev: { product: string, label: string, start: number, end: number } | null = null
  for (const s of list) {
    if (s.kind === 'add_on' || s.kind === 'transfer') {
      // Transport with a held departure sits at it (#566); otherwise with the stop before
      const at = s.kind === 'transfer' && s.at ? toMinutes(s.at) : s.arrival != null ? LANDS_BY_DEFAULT : (prev?.start ?? cursor)
      items.push({ type: 'stop', product: s.product, label: s.label, kind: s.kind, start: toClock(at), end: null, day, ...(s.arrival != null ? { arrival: s.arrival } : {}) })
      continue
    }
    let earliest = upToHalfHour(cursor)
    if (s.kind === 'meal') earliest = Math.max(earliest, isDinner(s) ? DINNER_FROM : LUNCH_FROM)
    const scheduled = (s.startTimes ?? []).map(toMinutes).sort((x, y) => x - y).find(t => t >= earliest)
    if (scheduled != null) earliest = scheduled
    const at = s.at ? toMinutes(s.at) : earliest
    const minutes = s.durationMinutes ?? (s.kind ? DEFAULT_MINUTES[s.kind] : 120)
    if (prev && at - prev.end >= GAP_AT_LEAST) items.push({ type: 'gap', start: toClock(prev.end), minutes: at - prev.end, after: prev.product, day })
    items.push({
      type: 'stop', product: s.product, label: s.label, kind: s.kind, start: toClock(at), end: toClock(at + minutes),
      pinned: !!s.at,
      clash: (s.at ? clashFor(s, at, cursor, prev, before) : missedLastStart(s, earliest, scheduled)) ?? (landed ? afterFlight(s, at, minutes, landed) : null),
      suggested: toClock(earliest),
      day
    })
    prev = { product: s.product, label: s.label, start: at, end: at + minutes }
    cursor = Math.max(cursor, at + minutes + BUFFER)
  }
  return { cursor, prev }
}

/** Why a time the guest chose doesn't work; null when it does */
function clashFor(s: LayoutStop, start: number, cursor: number, prev: { label: string, end: number } | null, before: string | null): string | null {
  if (prev && start < prev.end) return `Starts before ${prev.label.charAt(0).toLowerCase()}${prev.label.slice(1)} ends at ${toClock(prev.end)}`
  if (!prev && start < cursor - BUFFER) return before ?? `The day starts at ${toClock(cursor)}`
  if (s.kind === 'meal' && !isDinner(s) && start < LUNCH_FROM) return 'Lunch is served from 12:00'
  if (s.kind === 'meal' && !isDinner(s) && start > LUNCH_LAST_START) return 'Lunch is usually served until 16:00; I\'d check with the kitchen'
  if (s.kind === 'meal' && isDinner(s) && start < DINNER_FROM) return 'Dinner is served from 18:30'
  const times = s.startTimes ?? []
  if (times.length && !times.includes(toClock(start))) return `This starts at ${listTimes(times)} only`
  return null
}
/** A stop a flight pushes too late (#540): into the night, or a lunch at dinnertime */
function afterFlight(s: LayoutStop, at: number, minutes: number, landed: { at: number, later: boolean }): string | null {
  const fix = `${landed.later ? 'Put it on another day' : 'Take it out'}, or pick an earlier flight.`
  if (s.kind === 'meal' && !isDinner(s) && at > LUNCH_LAST_START) return `Your flight lands at ${toClock(landed.at)}, so lunch would be at ${toClock(at)}. ${fix}`
  if (at + minutes > TOO_LATE) return `Your flight lands at ${toClock(landed.at)}, so this would run from ${toClock(at)} to ${toClock(at + minutes)}. ${fix}`
  return null
}

/** Laid out after its last start time: the day before it runs too long */
function missedLastStart(s: LayoutStop, earliest: number, scheduled: number | undefined): string | null {
  const times = (s.startTimes ?? []).map(toMinutes).sort((x, y) => x - y)
  if (!times.length || scheduled != null || earliest <= times.at(-1)!) return null
  return `The last start that day is ${toClock(times.at(-1)!)}; the stops before run past it`
}
const listTimes = (t: string[]) => t.length === 1 ? t[0]! : `${t.slice(0, -1).join(', ')} or ${t.at(-1)}`

const STRUCTURAL = (k: StopKind | null) => k === 'transfer' || k === 'stay_night'

/**
 * Move a stop to a new start time (drag or nudge): it takes its place in
 * the order by that time and keeps the time as the guest's choice. Other
 * stops keep theirs; unpinned stops after it flow on from it.
 */
export function moveStop(stops: LayoutStop[], product: string, at: string, opts: { nights?: number } = {}): LayoutStop[] {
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
export function nudgeStop(stops: LayoutStop[], product: string, minutes: number, opts: { nights?: number } = {}): LayoutStop[] {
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
}

/** What moving a stop to `at` would do: its clash, and a late return */
export function previewStart(stops: LayoutStop[], product: string, at: string, opts: { nights?: number } = {}): StartPreview {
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
export function startOptions(stops: LayoutStop[], product: string, opts: { nights?: number } = {}): StartOption[] {
  const now = layoutDay(stops, opts).find(i => i.type === 'stop' && i.product === product)
  const stop = stops.find(s => s.product === product)
  if (!now || now.type !== 'stop' || !stop) return []
  const kind = stop.kind ?? guessKind(stop.product, stop.label)
  if (kind === 'transfer' || kind === 'stay_night' || kind === 'add_on') return []
  let times: number[]
  if (stop.startTimes?.length) times = stop.startTimes.map(toMinutes)
  else {
    const [from, to] = kind === 'meal' ? (isDinner(stop) ? [DINNER_FROM, 21 * 60] : [LUNCH_FROM, LUNCH_LAST_START]) : [7 * 60, 19 * 60]
    times = []
    for (let t = from; t <= to; t += 30) times.push(t)
  }
  const all = [...new Set([...times, toMinutes(now.start), ...(now.suggested ? [toMinutes(now.suggested)] : [])])].sort((a, b) => a - b)
  return all.map((t) => {
    const at = toClock(t)
    return { at, ...previewStart(stops, product, at, opts), current: at === now.start, suggested: at === now.suggested }
  })
}
