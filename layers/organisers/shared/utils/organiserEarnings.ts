/**
 * What an organiser reads about their share (#992, D429, canvas "Organisers",
 * earnings A): the next payment, and a line for each booking on their trips or
 * by their page. Pure; the server gives the rows and the pages show the words.
 * Amounts are theirs alone: never a rate, a margin or what a guest paid.
 */
const DAY = 86_400_000
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)

/** The Monday a trip's share goes on the payment list: the first one once its month has ended, or the next one if that has gone by */
export function dueMonday(lastDay: string, today: string): string {
  const next = Date.UTC(Number(lastDay.slice(0, 4)), Number(lastDay.slice(5, 7)), 1)
  const from = Math.max(next, Date.parse(`${today}T00:00:00Z`))
  return iso(from + ((8 - new Date(from).getUTCDay()) % 7) * DAY)
}

export interface EarningRow {
  code: string
  /** The trip's title, or its occasion when it came by their page */
  title: string
  /** By their page's link, not a trip they opened */
  byPage: boolean
  date: string
  lastDay: string
  /** Null until it is worked out, after the trip */
  amountPesewas: number | null
  /** Part of it went back to someone, so the share is smaller */
  partRefunded: boolean
  /** On a payout, and where that stands; null when not on one yet */
  payout: { status: string, paidOn: string | null } | null
  /** Paid by hand outside the list */
  paidOn: string | null
}
export type EarningState = 'to_come' | 'working' | 'due' | 'on_list' | 'paid'
export interface EarningLine extends Omit<EarningRow, 'payout'> { state: EarningState, /** The Monday it goes out, while it is owed; null while it waits for more */ dueOn: string | null }

export interface EarningsView {
  /** What goes out next, before tax; null with nothing owed */
  next: { amountPesewas: number, /** The Monday it is due; null once it is on the payment list, waiting to be sent, or while it waits for more */ on: string | null, /** Less than the smallest payment: it waits for more */ waits: boolean } | null
  toCome: number
  paidPesewas: number
  trips: EarningLine[]
  /** Months with something earned, newest first, for the statement */
  months: string[]
}

export function earningsView(rows: EarningRow[], today: string, minPesewas: number): EarningsView {
  const trips = rows.map(({ payout, ...r }): EarningLine => {
    const paidOn = r.paidOn ?? (payout?.status === 'paid' ? payout.paidOn : null)
    const state: EarningState = r.amountPesewas == null ? (r.lastDay < today ? 'working' : 'to_come') : paidOn ? 'paid' : payout ? 'on_list' : 'due'
    return { ...r, paidOn, state, dueOn: state === 'due' ? dueMonday(r.lastDay, today) : null }
  }).sort((a, b) => b.date.localeCompare(a.date) || a.code.localeCompare(b.code))
  // On a list already: that is next, whatever is due later
  const listed = trips.filter(t => t.state === 'on_list' && t.amountPesewas)
  // Each Monday takes what has ended, and what an earlier one left for being too little; the rest waits, with no day to promise
  const due = trips.filter(t => t.state === 'due' && t.amountPesewas)
  const sum = (of: EarningLine[]) => of.reduce((n, t) => n + t.amountPesewas!, 0)
  let waiting: EarningLine[] = []
  let first: { amountPesewas: number, on: string | null, waits: boolean } | null = null
  for (const monday of [...new Set(due.map(t => t.dueOn!))].sort()) {
    waiting.push(...due.filter(t => t.dueOn === monday))
    if (sum(waiting) < minPesewas) continue
    for (const t of waiting) t.dueOn = monday
    first ??= { amountPesewas: sum(waiting), on: monday, waits: false }
    waiting = []
  }
  for (const t of waiting) t.dueOn = null
  return {
    next: listed.length ? { amountPesewas: sum(listed), on: null, waits: false } : first ?? (waiting.length ? { amountPesewas: sum(waiting), on: null, waits: true } : null),
    toCome: trips.filter(t => t.state === 'to_come').length,
    paidPesewas: trips.reduce((n, t) => n + (t.state === 'paid' ? t.amountPesewas ?? 0 : 0), 0),
    trips,
    months: [...new Set(trips.filter(t => t.amountPesewas).map(t => t.lastDay.slice(0, 7)))].sort().reverse()
  }
}
