/**
 * The trip card and Plan it with your group (#287, D66): which bookings have
 * a card, the day's stops for it, where and when to meet, and the words that
 * go to WhatsApp. Pure and unit-tested. Nothing here names a person or says
 * an amount. docs/code/34-bookings.md, "Trip card".
 */
import type { LayoutItem } from '../../../catalogue/shared/utils/dayLayout'

/** Booked, so the group can plan around it: not held, a request, or let go */
export const TRIP_STATUSES = new Set(['awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed'])

export interface TripStop { product: string, time: string, label: string, date: string, day: number, place: string | null, transfer: boolean }

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The stops of the laid-out day, each with its date and meeting point */
export function tripStops(items: LayoutItem[], firstDate: string, places: Record<string, string | null>): TripStop[] {
  return items.flatMap(i => i.type === 'stop'
    ? [{ product: i.product, time: i.start, label: i.label, date: addDays(firstDate, i.day), day: i.day, place: places[i.product] ?? null, transfer: i.kind === 'transfer' }]
    : [])
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/**
 * Where and when the group meets: the pick-up time when there's a transfer
 * (the place is set at booking), else 15 minutes before the first stop at
 * its meeting point.
 */
export function meetPoint(stops: TripStop[]): { time: string, place: string | null, pickup: boolean } | null {
  const first = stops.find(s => s.day === 0) ?? stops[0]
  if (!first) return null
  if (first.transfer) return { time: first.time, place: null, pickup: true }
  return { time: toClock(Math.max(toMin(first.time) - 15, 0)), place: first.place, pickup: false }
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
