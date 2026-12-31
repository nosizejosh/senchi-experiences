/**
 * The part of iCalendar (RFC 5545) that Airbnb, Booking.com and the rest use
 * to swap which nights are taken (#65, D316). Pure and unit-tested. Reading
 * is careful on purpose: a calendar that can't be read whole is an error,
 * never "nothing is booked", because an empty answer frees nights.
 */
import { type BrandNames, calendarProgram } from '../../../themes/shared/utils/siteBrand'
export interface ChannelEvent {
  /** First night, YYYY-MM-DD */
  startsOn: string
  /** The day it leaves: not a night taken */
  endsOn: string
  /** Read to tell a booking from a closed date, then dropped: some channels put the guest's name here */
  summary: string
}

/** What stops a calendar being read, in words a host can act on */
export class CalendarError extends Error {}

/** As many events as one stay's calendar can sensibly have; more is something else */
export const EVENTS_MAX = 3000

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** 20280407 or 20280407T140000Z as its day; the channels write days, so a time only ever names one */
function dayOf(value: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})(T\d{6}Z?)?$/.exec(value.trim())
  if (!m) return null
  const iso = `${m[1]}-${m[2]}-${m[3]}`
  return Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) || new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) !== iso ? null : iso
}

/** P3D or P1W, and PT12H as a day begun */
function durationDays(value: string): number | null {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(T.+)?$/.exec(value.trim())
  if (!m || (!m[1] && !m[2] && !m[3])) return null
  return Number(m[1] ?? 0) * 7 + Number(m[2] ?? 0) + (m[3] ? 1 : 0)
}

export function parseCalendar(text: string): ChannelEvent[] {
  // Long lines are folded onto the next, which starts with a space or a tab
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n').map(l => l.trimEnd()).filter(Boolean)
  if (!/^BEGIN:VCALENDAR$/i.test(lines[0] ?? '')) throw new CalendarError('That link doesn\'t lead to a calendar.')
  if (!/^END:VCALENDAR$/i.test(lines.at(-1) ?? '')) throw new CalendarError('The calendar arrived cut short.')
  const out: ChannelEvent[] = []
  let e: { start?: string, end?: string, duration?: string, summary: string, cancelled: boolean, repeats: boolean } | null = null
  let inner = 0
  for (const line of lines) {
    const at = line.search(/[:;]/)
    const name = (at < 0 ? line : line.slice(0, at)).toUpperCase()
    // The value starts at the first colon outside quotes: DTSTART;TZID="Africa/Accra":2028…
    const colon = /^(?:[^":]|"[^"]*")*/.exec(line)![0].length
    const value = line.slice(colon + 1)
    if (name === 'BEGIN' && value.toUpperCase() === 'VEVENT') {
      if (e) throw new CalendarError('The calendar has an event that never ends.')
      e = { summary: '', cancelled: false, repeats: false }
      continue
    }
    if (!e) continue
    // An alarm inside an event has a DURATION of its own
    if (name === 'BEGIN') { inner++; continue }
    if (name === 'END' && inner) { inner--; continue }
    if (inner) continue
    if (name === 'DTSTART') e.start = value
    else if (name === 'DTEND') e.end = value
    else if (name === 'DURATION') e.duration = value
    else if (name === 'SUMMARY') e.summary = value
    else if (name === 'STATUS') e.cancelled = /^CANCELLED$/i.test(value)
    else if (name === 'RRULE' || name === 'RDATE') e.repeats = true
    else if (name === 'END') {
      if (value.toUpperCase() !== 'VEVENT') throw new CalendarError('The calendar has an event that never ends.')
      const done = e
      e = null
      if (done.cancelled) continue
      if (done.repeats) throw new CalendarError('The calendar has repeating events, which can\'t be read as nights.')
      const startsOn = dayOf(done.start ?? '')
      if (!startsOn) throw new CalendarError('The calendar has an event with no date.')
      const days = done.duration == null ? null : durationDays(done.duration)
      const endsOn = done.end != null ? dayOf(done.end) : done.duration != null ? (days == null ? null : addDays(startsOn, days)) : addDays(startsOn, 1)
      if (!endsOn || endsOn < startsOn) throw new CalendarError('The calendar has an event whose dates don\'t make sense.')
      // An event that starts and ends on one day still takes that night
      out.push({ startsOn, endsOn: endsOn === startsOn ? addDays(startsOn, 1) : endsOn, summary: done.summary.replace(/\\([,;\\])/g, '$1') })
      if (out.length > EVENTS_MAX) throw new CalendarError('The calendar has too many events to be one stay\'s.')
    }
  }
  if (e) throw new CalendarError('The calendar has an event that never ends.')
  return out
}

/** Runs of nights in a row, so a week is one event: [first night, the day after the last] */
export function runsOf(nights: string[]): Array<{ startsOn: string, endsOn: string }> {
  const out: Array<{ startsOn: string, endsOn: string }> = []
  for (const n of [...new Set(nights)].sort()) {
    const last = out.at(-1)
    if (last && last.endsOn === n) last.endsOn = addDays(n, 1)
    else out.push({ startsOn: n, endsOn: addDays(n, 1) })
  }
  return out
}

const plain = (iso: string) => iso.replaceAll('-', '')

/**
 * A stay's nights that can't be sold, as a calendar for a channel to read.
 * It says when and nothing else: no guest, no booking code, no reason.
 */
export function buildCalendar(nights: string[], o: { uid: string, host: string, now: Date, brand: Pick<BrandNames, 'name'> }): string {
  const stamp = `${o.now.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${calendarProgram(o.brand)}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']
  for (const r of runsOf(nights)) {
    lines.push('BEGIN:VEVENT', `UID:${plain(r.startsOn)}-${o.uid}@${o.host}`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${plain(r.startsOn)}`, `DTEND;VALUE=DATE:${plain(r.endsOn)}`, 'SUMMARY:Not available', 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return `${lines.join('\r\n')}\r\n`
}
