/**
 * The trip card and Plan it with your group (#287, D66): which bookings have
 * a card, the day's stops for it, where and when to meet, and the words that
 * go to WhatsApp. Pure and unit-tested. Nothing here names a person or says
 * an amount. docs/code/34-bookings.md, "Trip card".
 */
import type { GateView } from '../../../gates/shared/utils/gate'
import type { LayoutItem, LayoutStop, StopKind } from '../../../catalogue/shared/utils/dayLayout'

/** Booked, so the group can plan around it: not held, a request, or let go */
export const TRIP_STATUSES = new Set(['awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed'])

export interface TripStop { product: string, time: string, label: string, date: string, day: number, place: string | null, transfer: boolean, /** An airport pick-up's arrival, 0 first (#540) */ arrival?: number, /** Its pin, for Directions, and its gate when it has one (#1307) */ at?: { lat: number, lng: number } | null, gate?: { view: GateView, path: string | null } | null }
/** Where a stop is: its line of words, or with its pin and gate */
export type StopWhere = string | null | Pick<TripStop, 'place' | 'at' | 'gate'>

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The stops of the laid-out day, each with its date and meeting point */
export function tripStops(items: LayoutItem[], firstDate: string, places: Record<string, StopWhere>): TripStop[] {
  const where = (product: string) => {
    const p = places[product] ?? null
    return typeof p === 'object' && p ? { place: p.place, at: p.at ?? null, gate: p.gate ?? null } : { place: p }
  }
  return items.flatMap(i => i.type === 'stop'
    ? [{ product: i.product, time: i.start, label: i.label, date: addDays(firstDate, i.day), day: i.day, ...where(i.product), transfer: i.kind === 'transfer', ...(i.arrival != null ? { arrival: i.arrival } : {}) }]
    : [])
}

/** A booking line as the day's layout needs it (#540: an airport pick-up's line carries its arrival) */
export interface LineForLayout {
  slug: string
  label: string
  day: number
  startTime: string | null
  kind: StopKind | null
  durationMinutes: number | null
  place?: { lat: number, lng: number } | null
  waitMinutes?: number | null
  /** An airport drop-off (#644): with no flight yet (an assistant's, or a staff quote's) it follows the day's last stop */
  out?: boolean
  arrival?: { at: string, /** a flight home (#644): the line starts when its car leaves */ out?: boolean, nextDay?: boolean, /** shares cars (#737) */ ride?: { n: number } } | null
}

/**
 * A booking's lines as the planner laid them out (#540, D262): each stop
 * once, an airport pick-up's arrival lines together as its arrivals, so the
 * booked day opens at the airport like the plan did. Lines in booking order.
 */
export function linesToLayout(lines: LineForLayout[]): LayoutStop[] {
  const out: LayoutStop[] = []
  const pickups = new Map<string, LayoutStop>()
  for (const l of lines) {
    if (l.arrival) {
      const flight = { at: l.arrival.at, day: l.day, ...(l.arrival.out && l.startTime ? { carAt: l.startTime.slice(0, 5), nextDay: !!l.arrival.nextDay } : {}), ...(l.arrival.ride ? { ride: l.arrival.ride.n } : {}) }
      const had = pickups.get(l.slug)
      if (had) {
        had.arrivals!.push(flight)
        continue
      }
      const s: LayoutStop = { product: l.slug, label: l.label, kind: l.kind, durationMinutes: l.durationMinutes, day: l.day, place: l.place ?? null, waitMinutes: l.waitMinutes ?? null, arrivals: [flight], ...(l.arrival.out ? { out: true } : {}) }
      pickups.set(l.slug, s)
      out.push(s)
      continue
    }
    if (l.out && !l.startTime) {
      out.push({ product: l.slug, label: l.label, kind: l.kind, durationMinutes: l.durationMinutes, day: l.day, place: l.place ?? null, out: true, arrivals: [{ at: '', day: l.day }] })
      continue
    }
    out.push({ product: l.slug, label: l.label, kind: l.kind, durationMinutes: l.durationMinutes, ...(l.startTime ? { at: l.startTime.slice(0, 5) } : {}), day: l.day, place: l.place ?? null })
  }
  return out
}

/**
 * A booked day for the group's own page (#753), which anyone with the link
 * may read: cars from the airport together, with no landing time, and home by
 * the first car, since each flight is its member's and the organisers' (D298);
 * and a stay once, with a night a weather change added inside it.
 */
export function groupDayLines<T extends LineForLayout>(lines: T[]): T[] {
  const out: T[] = []
  for (const l of lines) {
    const i = l.arrival || l.kind === 'stay_night' ? out.findIndex(x => x.slug === l.slug) : -1
    if (l.arrival && !l.arrival.out) {
      if (i < 0) out.push({ ...l, arrival: null, startTime: null })
      else if (l.day < out[i]!.day) out[i] = { ...out[i]!, day: l.day }
    }
    else if (i < 0) out.push(l)
    else if (l.arrival && `${l.day}${l.startTime}` < `${out[i]!.day}${out[i]!.startTime}`) out[i] = l
  }
  return out
}

/** The line a laid-out stop came from: an arrival by its place among its product's arrival lines, anything else by product and day */
export function lineForStop<T extends { slug: string, day: number, arrival?: unknown }>(lines: T[], s: { product: string, day: number, arrival?: number }): T | undefined {
  // A drop-off with no flight yet is laid out as one departure, but its line has none
  if (s.arrival != null) return lines.filter(l => l.slug === s.product && l.arrival)[s.arrival] ?? lines.find(l => l.slug === s.product && l.day === s.day && !l.arrival)
  return lines.find(l => l.slug === s.product && l.day === s.day && !l.arrival)
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/**
 * Where and when the group meets: the pick-up time when there's a transfer
 * (the place is set at booking), else 15 minutes before the first stop at
 * its meeting point.
 */
export function meetPoint(stops: TripStop[]): { time: string, place: string | null, pickup: boolean, at?: TripStop['at'], gate?: TripStop['gate'] } | null {
  const first = stops.find(s => s.day === 0) ?? stops[0]
  if (!first) return null
  if (first.transfer) return { time: first.time, place: null, pickup: true }
  return { time: toClock(Math.max(toMin(first.time) - 15, 0)), place: first.place, pickup: false, ...(first.at ? { at: first.at } : {}), ...(first.gate ? { gate: first.gate } : {}) }
}

/** The card's heading: Growth's title for the occasion, else the occasion */
export const tripTitle = (o: { title: string | null, occasion: string }) => o.title ?? o.occasion

/**
 * What Plan it with your group sends: the title, the date, the first stops
 * with their times, where to meet, and the card's link inside the text
 * (WhatsApp drops a link sent beside a file).
 */
export function shareText(o: { title: string, invite: string | null, dateWords: string, stops: TripStop[], url: string }): string {
  const meet = meetPoint(o.stops)
  const day0 = o.stops.filter(s => s.day === 0 && !s.transfer)
  const plan = day0.slice(0, 3).map(s => `${s.label} at ${s.time}`).join(', ')
  return [
    `${o.title}, ${o.dateWords}`,
    o.invite,
    plan ? `${plan}.` : null,
    meet ? (meet.pickup ? `Pick-up at ${meet.time}.` : `Meet at ${meet.time}${meet.place ? ` at ${meet.place}` : ''}.`) : null,
    `The plan: ${o.url}`
  ].filter(Boolean).join('\n')
}

/** The card's link as shared, counted by campaign (#275) */
export const sharedLink = (origin: string, path: string) => `${origin}${path}?utm_source=whatsapp&utm_campaign=group-plan`

const clockAdd = (t: string, m: number) => {
  const total = Math.min(Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) + m, 23 * 60 + 59)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** Calendar events for the trip's stops: an hour each, 15 minutes for a pick-up, at the meeting point */
export const tripEvents = (stops: TripStop[]) => stops.map(s => ({ date: s.date, start: s.time, end: clockAdd(s.time, s.transfer ? 15 : 60), title: s.label, location: s.place }))
