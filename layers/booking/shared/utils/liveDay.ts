/**
 * The trip on the day (#132, D204 to D207): what the guest's Now card says,
 * which taps a partner has, when nothing has been heard, whether a phone is
 * near the meeting place, who may see a guest's number, and when a shared
 * link stops. Pure and unit-tested; every status comes from a tap (a
 * partner's, or the guest's own), never from tracking. Accra is GMT all
 * year, so a time in UTC is the clock on the wall (as in weather.ts).
 * docs/code/50-trip-companion.md. Late, near and the day's end are System →
 * Reminders' (#660, D271): the server sends them with the live view.
 */
import { LIVE_DAY_RULES, type LiveDayRules } from './liveDayRules'

/** The live day's timings: the server's, or the defaults (as built) */
export type LiveTimings = Pick<LiveDayRules, 'lateMinutes' | 'nearMetres' | 'endHours'>
const TIMINGS: LiveTimings = LIVE_DAY_RULES.defaults

export type PartnerKind = 'on_my_way' | 'here' | 'picked_up' | 'guests_arrived' | 'boarding' | 'back'
export type EventKind = PartnerKind | 'checked_in' | 'undone'

/** One row of trip_event, as the server sends it (never changed; an undo is a row that names the one it undoes) */
export interface TripEvent {
  id: string
  lineId: string
  kind: EventKind
  /** The minutes a driver said, for on_my_way */
  minutes: number | null
  /** For kind 'undone': the event it takes back */
  undoes: string | null
  /** ISO time */
  at: string
  source: 'partner' | 'guest'
}

/** The taps a transfer has, and every other stop has (D205) */
export const TRANSFER_TAPS: PartnerKind[] = ['on_my_way', 'here', 'picked_up']
export const STOP_TAPS: PartnerKind[] = ['guests_arrived', 'boarding', 'back']
/** The minutes a driver chooses with On my way */
export const ETA_CHOICES = [10, 20, 30, 40, 60]

export const UNDO_MS = 2 * 60_000
/** A transfer's partner sees the lead guest's name and phone from this long before the pick-up to this long after (D205) */
export const CONTACT_BEFORE_MS = 2 * 3_600_000
export const CONTACT_AFTER_MS = 2 * 3_600_000

/** What a partner may tap on a stop, in order */
export const tapsFor = (transfer: boolean): PartnerKind[] => transfer ? TRANSFER_TAPS : STOP_TAPS

/** Why a partner's tap is refused, or null when it is fine */
export function tapProblem(transfer: boolean, kind: string, minutes: number | null | undefined): string | null {
  if (!tapsFor(transfer).includes(kind as PartnerKind)) return transfer ? 'A transfer has On my way, Here and Picked up.' : 'A stop has Guests arrived, Boarding and Back.'
  if (kind === 'on_my_way') {
    if (minutes == null || !ETA_CHOICES.includes(minutes)) return 'Say how far you are: 10, 20, 30, 40 or 60 minutes.'
  }
  else if (minutes != null) return 'Minutes only go with On my way.'
  return null
}

/** The clock time of an ISO instant, "06:20" */
export const clock = (iso: string): string => new Date(iso).toISOString().slice(11, 16)

/** The events still standing: each undone one and the undo row itself are gone; oldest first */
export function standing(events: TripEvent[]): TripEvent[] {
  const gone = new Set(events.filter(e => e.kind === 'undone' && e.undoes).map(e => e.undoes))
  return events.filter(e => e.kind !== 'undone' && !gone.has(e.id)).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
}

/** The latest standing tap of a line, or null */
export function latest(events: TripEvent[], lineId: string): TripEvent | null {
  const mine = standing(events.filter(e => e.lineId === lineId))
  return mine.at(-1) ?? null
}

/** Whether a tap can still be taken back: the latest standing tap of its line, by the same side, within 2 minutes */
export function canUndo(events: TripEvent[], eventId: string, side: 'partner' | 'guest', now: Date): boolean {
  const e = events.find(x => x.id === eventId)
  if (!e || e.kind === 'undone' || e.source !== side) return false
  const last = latest(events, e.lineId)
  return !!last && last.id === e.id && now.getTime() - Date.parse(e.at) <= UNDO_MS
}

/** Minutes from now to a stop's start (negative once it has started); null for an all-day stop */
export function minutesUntil(date: string, time: string, now: Date): number | null {
  if (!/^\d\d:\d\d$/.test(time)) return null
  return Math.round((Date.parse(`${date}T${time}:00Z`) - now.getTime()) / 60_000)
}

/** "in 38 min", "in 2 h 23", "now" */
export function untilWords(minutes: number): string {
  if (minutes <= 0) return 'now'
  if (minutes < 60) return `in ${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `in ${h} h ${String(m).padStart(2, '0')}` : `in ${h} h`
}

export interface LiveStop {
  lineId: string
  date: string
  /** 'HH:MM', or '' for an all-day stop */
  time: string
  label: string
  /** The partner's name */
  who: string
  transfer: boolean
  /** Where to meet, in words, for a stop that has one */
  place: string | null
  /** A partner (not the host itself) runs it, so someone can tap its status; false means no taps will come */
  tappable?: boolean
}

export interface NowWords {
  title: string
  line: string
  /** 0 to 3: how far along the stop's taps are, for the strip under the card; null when it has none */
  step: number | null
  /** The pick-up is late: offer Call and WhatsApp */
  late: boolean
  /** When the last tap was, "06:20", or null */
  updated: string | null
}

/** Is a pick-up late: no Here or Picked up tap this long after its time (D205) */
export function pickupLate(stop: LiveStop, events: TripEvent[], now: Date, t: Pick<LiveTimings, 'lateMinutes'> = TIMINGS): boolean {
  // Nobody can tap a stop the host runs itself: silence then means nothing (#132 review)
  if (!stop.transfer || stop.tappable === false || !/^\d\d:\d\d$/.test(stop.time)) return false
  const last = latest(events, stop.lineId)
  if (last && (last.kind === 'here' || last.kind === 'picked_up')) return false
  return now.getTime() - Date.parse(`${stop.date}T${stop.time}:00Z`) >= t.lateMinutes * 60_000
}

/** What the Now card says for one stop (D204). The words say what the partner told me, never what is true on the road */
export function nowWords(stop: LiveStop, events: TripEvent[], now: Date, t: LiveTimings = TIMINGS): NowWords {
  const last = latest(events, stop.lineId)
  const updated = last ? clock(last.at) : null
  const mins = minutesUntil(stop.date, stop.time, now)
  if (stop.transfer) {
    if (pickupLate(stop, events, now, t)) {
      return {
        title: 'I haven\'t heard from your driver',
        line: `${last ? `No update since ${clock(last.at)}` : 'No update yet'}, and it's ${clock(now.toISOString())}. Call first. If there's no answer, a person here will help.`,
        step: last?.kind === 'on_my_way' ? 1 : 0, late: true, updated
      }
    }
    switch (last?.kind) {
      case 'on_my_way':
        return { title: 'Your driver is on the way', line: `About ${last.minutes} minutes, as ${stop.who} told me at ${clock(last.at)}. That's their estimate, not a map.`, step: 1, late: false, updated }
      case 'here':
        return { title: 'Your driver is outside', line: `${stop.who} tapped Here at ${clock(last.at)}.`, step: 2, late: false, updated }
      case 'picked_up':
        return { title: 'You\'re on your way', line: `Picked up at ${clock(last.at)}.`, step: 3, late: false, updated }
      default:
        return { title: `Your driver will collect you at ${stop.time || 'the time we agreed'}`, line: stop.tappable === false ? 'Your host arranges it.' : 'I\'ll tell you when they start.', step: 0, late: false, updated }
    }
  }
  switch (last?.kind) {
    case 'guests_arrived':
    case 'checked_in':
      return { title: 'You\'re checked in', line: `${stop.who} knows you're here${last.kind === 'checked_in' ? '' : ' (they tapped Guests arrived)'}.${stop.time ? ` ${stop.label} is at ${stop.time}.` : ''}`, step: null, late: false, updated }
    case 'boarding':
      return { title: `${stop.label}: boarding now`, line: `${stop.who} tapped Boarding at ${clock(last.at)}.`, step: null, late: false, updated }
    case 'back':
      return { title: `Back from ${stop.label}`, line: `${stop.who} tapped Back at ${clock(last.at)}.`, step: null, late: false, updated }
    default: {
      const where = stop.place ? ` at ${stop.place}` : ''
      if (mins != null && mins > 0 && mins <= 30) return { title: `${stop.label} starts ${untilWords(mins)}`, line: `Meet${where}.`, step: null, late: false, updated }
      return { title: stop.label, line: stop.time ? `${stop.time}${where}.` : `All day${where}.`, step: null, late: false, updated }
    }
  }
}

/** In the order they happen: by date, then time */
/** In the order they happen: by date, then time; an all-day stop after the timed ones of its day */
const keyOf = (s: LiveStop) => `${s.date}T${s.time || '24:00'}`
const inOrder = (stops: LiveStop[]) => [...stops].sort((a, b) => keyOf(a).localeCompare(keyOf(b)))
const startsAt = (s: LiveStop) => /^\d\d:\d\d$/.test(s.time) ? Date.parse(`${s.date}T${s.time}:00Z`) : null

/** A stop is behind us once it was tapped Picked up or Back, or the next stop has started (taps may never come) */
function finished(s: LiveStop, next: LiveStop | undefined, events: TripEvent[], now: Date): boolean {
  const k = latest(events, s.lineId)?.kind
  if (k === 'picked_up' || k === 'back') return true
  const t = next ? startsAt(next) : null
  return t != null && now.getTime() >= t
}

/** The stop the Now card is about: the first not behind us, else the last. Without `now`, only taps move it on */
export function currentStop(stops: LiveStop[], events: TripEvent[], now?: Date): LiveStop | null {
  const sorted = inOrder(stops)
  const open = sorted.find((s, i) => !finished(s, sorted[i + 1], events, now ?? new Date(0)))
  return open ?? sorted.at(-1) ?? null
}

/** The day is over: every stop is behind us, and the last one was tapped Back or Picked up or started `endHours` (3) ago */
export function dayOver(stops: LiveStop[], events: TripEvent[], now: Date, t: Pick<LiveTimings, 'endHours'> = TIMINGS): boolean {
  const sorted = inOrder(stops)
  const last = sorted.at(-1)
  if (!last) return false
  if (!sorted.slice(0, -1).every((s, i) => finished(s, sorted[i + 1], events, now))) return false
  const k = latest(events, last.lineId)?.kind
  if (k === 'back' || k === 'picked_up') return true
  const start = startsAt(last)
  return start == null ? now.toISOString().slice(0, 10) > last.date : now.getTime() >= start + t.endHours * 3_600_000
}

/** The stops after the current one, each with the time until it ("in 38 min") */
export function thenList(stops: LiveStop[], current: LiveStop | null, now: Date): { lineId: string, time: string, label: string, when: string }[] {
  const sorted = inOrder(stops)
  const at = current ? sorted.findIndex(s => s.lineId === current.lineId) : -1
  return sorted.slice(at + 1).map((s) => {
    const m = minutesUntil(s.date, s.time, now)
    return { lineId: s.lineId, time: s.time, label: s.label, when: m == null ? '' : untilWords(m) }
  })
}

/** The live day shows from the first stop's date to the day after the last (D204) */
export function isLiveDay(dates: string[], today: string): boolean {
  if (!dates.length) return false
  const first = [...dates].sort()[0]!
  const last = [...dates].sort().at(-1)!
  return today >= first && today <= plusDays(last, 1)
}

export function plusDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}

/** Metres between two places (haversine) */
export function distanceMetres(a: { lat: number, lng: number }, b: { lat: number, lng: number }): number {
  const rad = (d: number) => d * Math.PI / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return Math.round(2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h))))
}

/** Is a phone within `nearMetres` (300 m) of the meeting place; the position stays in the browser (D206) */
export const nearMeetingPlace = (phone: { lat: number, lng: number }, place: { lat: number, lng: number }, t: Pick<LiveTimings, 'nearMetres'> = TIMINGS): boolean => distanceMetres(phone, place) <= t.nearMetres

/** "about 3 km", "about 800 m": how far, rounded so it never claims precision */
export function farWords(metres: number): string {
  if (metres < 1000) return `about ${Math.max(100, Math.round(metres / 100) * 100)} m`
  return `about ${Math.round(metres / 1000)} km`
}

/** May a transfer's partner see the lead guest's name and phone now: from 2 hours before the pick-up to 2 hours after (D205) */
export function contactWindowOpen(stop: Pick<LiveStop, 'date' | 'time' | 'transfer'>, now: Date): boolean {
  if (!stop.transfer || !/^\d\d:\d\d$/.test(stop.time)) return false
  const t = Date.parse(`${stop.date}T${stop.time}:00Z`)
  return now.getTime() >= t - CONTACT_BEFORE_MS && now.getTime() <= t + CONTACT_AFTER_MS
}

/** When a shared link stops: the end of the day after the trip's last day (D207) */
export const shareEndsAt = (lastDate: string): string => `${plusDays(lastDate, 1)}T23:59:59.999Z`

export type ShareState = 'on' | 'stopped' | 'ended'

/** A link's state: stopped by the guest, ended by the date, or on */
export function shareState(s: { stoppedAt: string | null, endsAt: string }, now: Date): ShareState {
  if (s.stoppedAt) return 'stopped'
  return now.getTime() > Date.parse(s.endsAt) ? 'ended' : 'on'
}

/** A stop's status in two or three words, for the sky view and the family's page; null before any tap */
export function statusLabel(kind: EventKind | undefined | null, minutes?: number | null): string | null {
  switch (kind) {
    case 'on_my_way': return minutes ? `On the way, about ${minutes} min` : 'On the way'
    case 'here': return 'Driver is here'
    case 'picked_up': return 'Picked up'
    case 'guests_arrived':
    case 'checked_in': return 'Arrived'
    case 'boarding': return 'Boarding'
    case 'back': return 'Back'
    default: return null
  }
}

/**
 * The family's headline (D207): where the day is, in the third person, from
 * the same taps. Never a place beyond the stop's own name, never a number.
 */
export function familyHeadline(name: string, stops: LiveStop[], events: TripEvent[], now: Date, t: Pick<LiveTimings, 'endHours'> = TIMINGS): { title: string, updated: string | null } {
  const cur = currentStop(stops, events, now)
  if (cur && dayOver(stops, events, now, t)) return { title: `${name}'s day is done.`, updated: null }
  if (!cur) return { title: `${name}'s day hasn't started yet.`, updated: null }
  const last = latest(events, cur.lineId)
  const updated = last ? clock(last.at) : null
  if (cur.transfer) {
    if (last?.kind === 'on_my_way') return { title: `${name}'s driver is on the way, about ${last.minutes} minutes as of ${clock(last.at)}.`, updated }
    if (last?.kind === 'here') return { title: `${name}'s driver has arrived for the pick-up.`, updated }
    if (last?.kind === 'picked_up') return { title: `${name} is on the road.`, updated }
    return { title: `${name} is being picked up at ${cur.time || 'the agreed time'}.`, updated }
  }
  if (last?.kind === 'boarding') return { title: `${name} is boarding: ${cur.label}.`, updated }
  if (last?.kind === 'guests_arrived' || last?.kind === 'checked_in') return { title: `${name} has arrived for ${cur.label}.`, updated }
  const m = minutesUntil(cur.date, cur.time, now)
  return { title: m != null && m > 0 ? `Next for ${name}: ${cur.label}, ${untilWords(m)}.` : `${name} is at ${cur.label}.`, updated }
}

/** The first name of a contact name, for the family's page (never the rest of it) */
export const firstName = (full: string | null | undefined): string => (full ?? '').trim().split(/\s+/)[0]?.slice(0, 40) || 'Your traveller'
