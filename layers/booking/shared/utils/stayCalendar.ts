/**
 * The stay calendar (#145, D317): every stay by night, whoever sold it. Pure
 * and unit-tested (tests/unit/booking/stay-calendar.test.ts); the server
 * reads the nights in server/utils/stayCalendar.ts.
 */
import type { StayChannel, NightKind } from './channels'

/** One party in a stay for a run of nights: `to` is the day it leaves */
export interface StayCalendarSpan {
  productId: string
  from: string
  to: string
  via: 'here' | StayChannel
  /** A guest's name for a booking here; the channel's name for one there */
  label: string
  /** A booking here: its code, and whether the guest is still paying */
  code?: string
  paying?: boolean
  /** More than one room for it, in a stay that sells several */
  rooms?: number
  /** A night there: a booking, a date closed by hand, or a channel that doesn't say */
  kind?: NightKind
}
export type StayNightState = 'open' | 'closed' | 'shared'
export interface StayCalendarCell {
  from: string
  nights: number
  span?: StayCalendarSpan
  /** It started before this window, or goes on after it */
  before?: boolean
  after?: boolean
  /** With nobody in it: open, not on sale, or taken by a room sharing the space */
  state?: StayNightState
}

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const daysFrom = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/** Nights in a row with the same key are one stay: the key says who (a booking's code, or a channel's event) */
export function joinNights<T extends { key: string, date: string }>(nights: T[]): Array<{ first: T, from: string, to: string }> {
  const out: Array<{ first: T, from: string, to: string }> = []
  const open = new Map<string, { first: T, from: string, to: string }>()
  for (const n of [...nights].sort((a, b) => a.date.localeCompare(b.date))) {
    const run = open.get(n.key)
    if (run && run.to === n.date) run.to = addDays(n.date, 1)
    else if (!run || run.to < n.date) {
      const next = { first: n, from: n.date, to: addDays(n.date, 1) }
      open.set(n.key, next)
      out.push(next)
    }
  }
  return out
}

/**
 * A stay's rows for a table, a cell to a run of nights. One row is enough
 * while each night has one party; a night with two gets a row for each, so
 * neither hides the other, ours first when they start together. The first row says why its empty nights are empty.
 */
export function stayRows(spans: StayCalendarSpan[], states: Record<string, StayNightState>, from: string, days: number): StayCalendarCell[][] {
  const end = addDays(from, days)
  const rows: StayCalendarSpan[][] = []
  for (const s of spans.filter(s => s.from < end && s.to > from).sort((a, b) => a.from.localeCompare(b.from) || Number(b.via === 'here') - Number(a.via === 'here') || b.to.localeCompare(a.to) || a.label.localeCompare(b.label))) {
    const free = rows.find(r => r.at(-1)!.to <= s.from)
    if (free) free.push(s)
    else rows.push([s])
  }
  // A night someone is in, on any row, isn't "open" on another
  const inUse = (d: string) => rows.some(r => r.some(s => s.from <= d && s.to > d))
  return (rows.length ? rows : [[]]).map((row, i) => {
    const cells: StayCalendarCell[] = []
    const empty = (until: string, d: string) => {
      for (; d < until; d = addDays(d, 1)) cells.push({ from: d, nights: 1, ...(i === 0 && !inUse(d) ? { state: states[d] ?? 'open' } : {}) })
    }
    let at = from
    for (const s of row) {
      const start = s.from < from ? from : s.from
      const stop = s.to > end ? end : s.to
      empty(start, at)
      cells.push({ from: start, nights: daysFrom(start, stop), span: s, ...(s.from < from ? { before: true } : {}), ...(s.to > end ? { after: true } : {}) })
      at = stop
    }
    empty(end, at)
    return cells
  })
}

/** The whole of a cell in words, for its label and a pointer resting on it */
export function spanWords(s: StayCalendarSpan, day: (iso: string) => string): string {
  const when = `${day(s.from)} to ${day(s.to)}`
  if (s.via === 'here') return `${s.label}, ${s.code}, ${when}${s.rooms ? `, ${s.rooms} rooms` : ''}${s.paying ? ', held until they pay' : ''}`
  const what = s.kind === 'booking' ? `Booked on ${s.label}` : s.kind === 'closed' ? `Closed by hand on ${s.label}` : `Booked or closed on ${s.label}`
  return `${what}, ${when}`
}
