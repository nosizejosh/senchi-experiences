/**
 * Taking a plan off the site (#96): a link that opens the same plan for
 * someone else, the day in the phone's calendar (.ics), and directions to
 * a meeting point. Nothing here carries a price: the link names stops by
 * slug, and whoever opens it gets prices fresh from the quote engine.
 * Directions are `mapsLink()` in maps.ts, kept apart so pages that only
 * need a link don't load the day layout.
 * docs/code/27-planner.md
 */
import { planPath } from '../../../themes/shared/utils/occasionAddress'
import type { LayoutItem, StopKind } from './dayLayout'
import { toClock, toMinutes } from './dayLayout'
import { type BrandNames, calendarProgram } from '../../../themes/shared/utils/siteBrand'

/**
 * A link that opens the planner with these stops, date, group and nights
 * (the planner's `?stay=&with=a,b@1` address, docs/code/27-planner.md).
 * The first stay is sent as the stay; stops after the first day say which day.
 */
export function planShareUrl(origin: string, theme: string, stops: Array<{ product: string, day?: number, kind?: StopKind | null }>, when: { date: string, guests: number, nights?: number }): string {
  const stay = stops.find(s => s.kind === 'stay_night')
  const rest = stops.filter(s => s !== stay).map(s => (s.day ? `${s.product}@${s.day}` : s.product))
  const q = new URLSearchParams()
  if (stay) q.set('stay', stay.product)
  if (rest.length) q.set('with', rest.join(','))
  q.set('date', when.date)
  q.set('guests', String(when.guests))
  if (stay && when.nights) q.set('nights', String(when.nights))
  return `${origin.replace(/\/$/, '')}${planPath(theme)}?${q.toString()}`
}

const SLUG = /^[a-z0-9-]{2,80}$/
const whole = (v: unknown, digits: number) => typeof v === 'string' && new RegExp(`^\\d{1,${digits}}$`).test(v) ? Number(v) : null

/**
 * The same address read back (#808): the stay, each other stop once with its day
 * (at most ten), and the date, group and nights as asked, for the planner to
 * check against its own limits. Null when it names no stop at all.
 */
export function readPlanLink(q: Record<string, unknown>): { stay: string | null, stops: Array<{ product: string, day: number }>, date: string | null, guests: number | null, nights: number | null } | null {
  const stay = typeof q.stay === 'string' && SLUG.test(q.stay) ? q.stay : null
  if (!stay && typeof q.with !== 'string') return null
  const stops = (typeof q.with === 'string' ? q.with.split(',') : []).map((x) => {
    const [product, d] = x.split('@')
    return { product: product ?? '', day: whole(d, 2) ?? 0 }
  }).filter(x => SLUG.test(x.product) && x.product !== stay).slice(0, 10)
  return { stay, stops: [...new Map(stops.map(x => [x.product, x])).values()], date: typeof q.date === 'string' ? q.date : null, guests: whole(q.guests, 3), nights: whole(q.nights, 2) }
}

export interface CalendarEvent {
  /** YYYY-MM-DD, Ghana time */
  date: string
  /** HH:MM */
  start: string
  /** HH:MM on `endDate` (or `date`) */
  end: string
  endDate?: string
  title: string
  location?: string | null
}

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/**
 * The day's stops and drives as calendar events, from the planner's layout
 * (`layoutDay`): each stop at its time (an hour when it has no end; a
 * transfer's pick-up is 15 minutes), a stay
 * from check-in to check-out on the day you leave (System → Planner's, 11:00 by default), and each drive
 * for its minutes. Free time, the night and "home" aren't events.
 */
export function calendarEvents(items: LayoutItem[], firstDate: string, opts: { nights?: number, places?: Record<string, string | null | undefined>, /** System → Planner's check-out, 'HH:MM' (#661) */ checkOut?: string } = {}): CalendarEvent[] {
  const out: CalendarEvent[] = []
  let day = 0
  for (const it of items) {
    if (it.type === 'day') {
      day = it.day
      continue
    }
    const date = addDays(firstDate, it.type === 'stop' ? it.day : day)
    if (it.type === 'stop') {
      if (it.kind === 'stay_night') {
        out.push({ date, start: it.start, end: opts.checkOut ?? '11:00', endDate: addDays(firstDate, Math.max(opts.nights ?? 1, 1)), title: it.label, location: opts.places?.[it.product] ?? null })
        continue
      }
      // A transfer is the pick-up; the drive that follows is its own event
      if (it.kind === 'transfer' && !it.end) {
        out.push({ date, start: it.start, end: toClock(toMinutes(it.start) + 15), title: `Pick-up: ${it.label}`, location: opts.places?.[it.product] ?? null })
        continue
      }
      const end = it.end && toMinutes(it.end) > toMinutes(it.start) ? it.end : toClock(toMinutes(it.start) + 60)
      out.push({ date, start: it.start, end, title: it.label, location: opts.places?.[it.product] ?? null })
    }
    else if (it.type === 'travel') {
      out.push({ date, start: it.start, end: toClock(toMinutes(it.start) + it.minutes), title: /^(drive|check out)/i.test(it.label) ? it.label : `On the road: ${it.label}` })
    }
  }
  return out
}

/** RFC 5545 text: backslash, semicolon, comma and new lines escaped */
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const stamp = (date: string, hhmm: string) => `${date.replace(/-/g, '')}T${hhmm.replace(':', '')}00Z`
/** Lines over 75 octets continue on the next line after a space */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line)
  if (bytes.length <= 75) return line
  const parts: string[] = []
  let current = ''
  let size = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (size + n > (parts.length ? 74 : 75)) {
      parts.push(current)
      current = ''
      size = 0
    }
    current += ch
    size += n
  }
  parts.push(current)
  return parts.join('\r\n ')
}

/**
 * An .ics calendar of the events. Ghana keeps UTC all year, so times are
 * written in UTC. `uid` makes each event's id stable, so adding the same plan
 * again updates it rather than doubling it in most calendar apps.
 */
export function buildIcs(events: CalendarEvent[], opts: { name: string, uid: string, brand: Pick<BrandNames, 'name'>, url?: string, note?: string, now?: Date }): string {
  const now = (opts.now ?? new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${calendarProgram(opts.brand, 'Planner')}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(opts.name)}`]
  events.forEach((e, i) => {
    const description = [opts.note, opts.url].filter(Boolean).join('\n')
    lines.push(
      'BEGIN:VEVENT',
      `UID:${opts.uid}-${i + 1}@senchi`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(e.date, e.start)}`,
      `DTEND:${stamp(e.endDate ?? e.date, e.end)}`,
      `SUMMARY:${esc(e.title)}`,
      ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
      ...(description ? [`DESCRIPTION:${esc(description)}`] : []),
      ...(opts.url ? [`URL:${opts.url}`] : []),
      'END:VEVENT'
    )
  })
  lines.push('END:VCALENDAR')
  return `${lines.map(fold).join('\r\n')}\r\n`
}
