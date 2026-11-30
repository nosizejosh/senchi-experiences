/**
 * The day against the sky (#111, D40): turns an occasion's stops into a
 * suggested timeline, so the planner can show each stop at its hour, the
 * drives between, free time and the time home. Pure and unit-tested
 * (tests/unit/catalogue/day-layout.test.ts). Times are suggestions; each
 * partner confirms theirs, and a schedule's start times win when known.
 *
 * Rules:
 * - A transfer means a day from Accra: pick-up at 07:00, about 90 minutes
 *   each way (the brief's Accra–Senchi time), and the drive back no earlier
 *   than 17:00, leaving any spare hour as free time before it.
 * - Experiences and day passes follow each other with 15 minutes between,
 *   starting on the half hour, or at the stop's first scheduled start time
 *   at or after that.
 * - Meals: lunch no earlier than 12:00, dinner (named so) no earlier than 18:30.
 * - Add-ons (a cake, a set-up) sit with the stop before them and take no time.
 * - A night's stay ends the day: check-in from 14:00, no drive home.
 */

export type StopKind = 'experience' | 'meal' | 'day_pass' | 'stay_night' | 'transfer' | 'add_on'

export interface LayoutStop {
  product: string
  label: string
  kind: StopKind | null
  durationMinutes: number | null
  /** 'HH:MM' start times from the schedule, if any */
  startTimes?: string[]
}

export type LayoutItem =
  | { type: 'stop', product: string, label: string, kind: StopKind | null, start: string, end: string | null }
  | { type: 'travel', label: string, start: string, minutes: number }
  | { type: 'gap', start: string, minutes: number }
  | { type: 'end', label: string, at: string }

export const DRIVE_MINUTES = 90
const PICKUP = 7 * 60
const RETURN_NOT_BEFORE = 17 * 60
const GAP_AT_LEAST = 45
const BUFFER = 15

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
  if (/transfer|pick-?up|shuttle|\bdriver?\b/.test(text)) return 'transfer'
  if (/lunch|dinner|breakfast|brunch|meal|supper/.test(text)) return 'meal'
  if (/day[- ]pass/.test(text)) return 'day_pass'
  if (/\bnight|\bstay\b|\bflat\b|check-?in/.test(text)) return 'stay_night'
  return null
}

export function layoutDay(input: LayoutStop[]): LayoutItem[] {
  const items: LayoutItem[] = []
  const stops = input.map(s => s.kind ? s : { ...s, kind: guessKind(s.product, s.label) })
  const transfer = stops.find(s => s.kind === 'transfer')
  const stay = stops.find(s => s.kind === 'stay_night')
  const daytime = stops.filter(s => s.kind !== 'transfer' && s.kind !== 'stay_night')
  let cursor = transfer ? PICKUP : 9 * 60

  if (transfer) {
    items.push({ type: 'stop', product: transfer.product, label: transfer.label, kind: 'transfer', start: toClock(PICKUP), end: null })
    items.push({ type: 'travel', label: 'About 90 minutes on the Akosombo road', start: toClock(PICKUP), minutes: DRIVE_MINUTES })
    cursor = PICKUP + DRIVE_MINUTES + BUFFER
  }

  for (const s of daytime) {
    if (s.kind === 'add_on') {
      items.push({ type: 'stop', product: s.product, label: s.label, kind: 'add_on', start: toClock(cursor), end: null })
      continue
    }
    let start = upToHalfHour(cursor)
    if (s.kind === 'meal') start = Math.max(start, isDinner(s) ? 18 * 60 + 30 : 12 * 60)
    const scheduled = (s.startTimes ?? []).map(toMinutes).sort((a, b) => a - b).find(t => t >= start)
    if (scheduled != null) start = scheduled
    const minutes = s.durationMinutes ?? (s.kind ? DEFAULT_MINUTES[s.kind] : 120)
    items.push({ type: 'stop', product: s.product, label: s.label, kind: s.kind, start: toClock(start), end: toClock(start + minutes) })
    cursor = start + minutes + BUFFER
  }

  if (stay) {
    const checkIn = Math.max(cursor, 14 * 60)
    items.push({ type: 'stop', product: stay.product, label: stay.label, kind: 'stay_night', start: toClock(checkIn), end: null })
    items.push({ type: 'end', label: 'The night by the Volta', at: toClock(checkIn) })
    return items
  }

  if (transfer) {
    const leave = Math.max(upToHalfHour(cursor - BUFFER), RETURN_NOT_BEFORE)
    const free = leave - (cursor - BUFFER)
    if (free >= GAP_AT_LEAST) items.push({ type: 'gap', start: toClock(cursor - BUFFER), minutes: free })
    items.push({ type: 'travel', label: 'Drive back to Accra', start: toClock(leave), minutes: DRIVE_MINUTES })
    items.push({ type: 'end', label: 'Home in Accra', at: toClock(leave + DRIVE_MINUTES) })
  }
  else {
    items.push({ type: 'end', label: 'The end of your day', at: toClock(cursor - BUFFER) })
  }
  return items
}
