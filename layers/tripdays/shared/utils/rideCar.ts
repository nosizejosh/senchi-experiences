/**
 * Which car goes for a booked ride (#1123, D533, D534), pure and unit-tested
 * (tests/unit/tripdays/ride-car.test.ts): whether a car is the one they
 * booked, a bigger one or a smaller one, how long it is out, and what a guest
 * may read of it, when. docs/code/98-ride-prices.md
 */
import { CONTACT_BEFORE_MS, contactWindowOpen } from '../../../booking/shared/utils/liveDay'
import { VEHICLE_KINDS, type VehicleKind } from '../../../catalogue/shared/utils/vehicles'

export type CarFit = 'same' | 'bigger' | 'smaller'
export interface CarSize { kind: VehicleKind, seats: number }

/** Against what was booked. Fewer seats, or a smaller sort with as many, is smaller: that one needs the guest's yes */
export function fitOf(booked: CarSize, car: CarSize): CarFit {
  if (booked.kind === car.kind && booked.seats === car.seats) return 'same'
  const order = (k: VehicleKind) => VEHICLE_KINDS.indexOf(k)
  return car.seats < booked.seats || (car.seats === booked.seats && order(car.kind) < order(booked.kind)) ? 'smaller' : 'bigger'
}

/** A ride, as far as how long its car is out goes */
export interface RideOut {
  date: string
  /** HH:MM; '' when nobody has said, and then the car is out all day */
  time: string
  /** Minutes by road: to the pick-up, the trip, and home from its end or from the pick-up. Null when it was never measured */
  road: { out: number, trip: number, home: number } | null
  /** It waits this long and brings them back */
  waitHours: number | null
  /** Hired for the day, so gone until the day is over */
  byDay: boolean
  /** How long the ride itself is said to take, where no road was measured */
  minutes: number | null
}
export interface Span { from: number, until: number }
const DAY = 86_400_000
const MINUTE = 60_000

/** From leaving the base to being back at it, with the time to get ready for the next. Milliseconds */
export function outFor(r: RideOut, o: { gapMinutes: number, unknownMinutes: number }): Span {
  const day = Date.parse(`${r.date}T00:00:00Z`)
  if (!/^\d\d:\d\d/.test(r.time)) return { from: day, until: day + DAY }
  const at = day + (Number(r.time.slice(0, 2)) * 60 + Number(r.time.slice(3, 5))) * MINUTE
  const from = at - (r.road?.out ?? 0) * MINUTE
  const trip = r.road?.trip ?? r.minutes ?? o.unknownMinutes
  // Waiting, it drives the guest back and goes home from where it picked them up
  const drive = r.waitHours == null ? trip + (r.road?.home ?? 0) : 2 * trip + r.waitHours * 60 + (r.road?.out ?? 0)
  const back = at + (drive + o.gapMinutes) * MINUTE
  return r.byDay ? { from: Math.min(from, day), until: Math.max(back, day + DAY) } : { from, until: back }
}
export const overlaps = (a: Span, b: Span) => a.from < b.until && b.from < a.until

/** When the guest is sent the car and the driver, and reads the plate and the number: two hours before (D205). Without a time, from the morning's `dayAt` minutes */
export const tellAt = (date: string, time: string, dayAt: number): number => /^\d\d:\d\d/.test(time)
  ? Date.parse(`${date}T${time.slice(0, 5)}:00Z`) - CONTACT_BEFORE_MS
  : Date.parse(`${date}T00:00:00Z`) + dayAt * MINUTE
/** "05:00", and its day when that is the evening before */
export const clockOf = (ms: number) => new Date(ms).toISOString().slice(11, 16)
export const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** One car as its guest reads it. The plate and the number are there only in the window, and left out by the server outside it */
export interface GuestCar { words: string, colour: string, kind: VehicleKind, seats: number, driver: string | null, plate: string | null, phone: string | null }
const firstOf = (name: string | null) => name?.trim().split(/\s+/)[0] || null
/** "White Toyota Hiace" */
export const rideCarWords = (c: { colour: string, make: string, model: string }) => `${c.colour} ${c.make} ${c.model}`.replace(/\s+/g, ' ').trim()
export function guestCar(c: { colour: string, make: string, model: string, kind: VehicleKind, seats: number, plate: string, driverName: string | null, driverPhone: string | null }, ride: { date: string, time: string }, now: Date): GuestCar {
  const open = plateOpen(ride, now)
  return { words: rideCarWords(c), colour: c.colour, kind: c.kind, seats: c.seats, driver: firstOf(c.driverName), plate: open ? c.plate : null, phone: open ? c.driverPhone : null }
}
/** D205's own window, from two hours before the pick-up to two hours after. With no time of its own, the day itself */
export const plateOpen = (ride: { date: string, time: string }, now: Date) => /^\d\d:\d\d/.test(ride.time)
  ? contactWindowOpen({ date: ride.date, time: ride.time.slice(0, 5), transfer: true }, now)
  : dateOf(now.getTime()) === ride.date

const andList = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`
/** One line for the message, whatever the number of cars: names, numbers, and cars with their plates */
export const driverLine = (cars: { colour: string, make: string, model: string, plate: string, driverName: string | null, driverPhone: string | null }[]) => ({
  name: andList(cars.map(c => c.driverName ?? '').filter(Boolean)),
  phone: andList([...new Set(cars.map(c => c.driverPhone ?? '').filter(Boolean))]),
  car: andList(cars.map(c => `${rideCarWords(c)}, ${c.plate}`))
})

/** What the guest is asked, in the message that says there is a question */
export const smallerCarWords = (a: { by: string, car: string, seats: number, day: string, back: string | null, until: string }) =>
  `${a.by} would like to send a smaller car on ${a.day}: a ${a.car} with ${a.seats} seats.${a.back ? ` You would get ${a.back} back.` : ''} Say yes or no on your booking by ${a.until}. If you don't answer, the one you booked stays.`

/** A paint for the drawing, from what the owner typed; grey for one we don't know */
const PAINTS: [RegExp, string][] = [
  [/white|cream|ivory|pearl/i, '#ffffff'], [/silver|grey|gray/i, '#b9c0c4'], [/black|charcoal/i, '#2b2b2b'], [/navy|blue/i, '#2f5f9e'], [/red|maroon|burgundy|wine/i, '#a8322d'],
  [/green|olive/i, '#3f6f4a'], [/yellow|gold/i, '#e2b33c'], [/orange/i, '#d9772b'], [/brown|bronze|beige|tan/i, '#8a6a4c'], [/purple/i, '#6b4a86']
]
export const paintOf = (colour: string) => PAINTS.find(([r]) => r.test(colour))?.[1] ?? '#8e9a9f'
