/**
 * The back office's view of bookings (#45, D104): what needs action today,
 * the words staff read for each status, the WhatsApp link to a guest and the
 * quote builder's starting prices. Pure, so the sums are unit-tested and the
 * page and the server agree. Ghana is on GMT all year, so a date in Accra is
 * the UTC date.
 */

export const ACTIVE_STATUSES = ['requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid'] as const
/** Booked: the places are kept and the day is going ahead */
export const BOOKED_STATUSES = new Set(['awaiting_partner', 'confirmed', 'balance_due', 'paid'])

/** Staff words for a status, with a colour for the badge */
export const STATUS_LABEL: Record<string, { label: string, color: 'neutral' | 'info' | 'warning' | 'success' | 'error' }> = {
  requested: { label: 'Wants a quote', color: 'warning' },
  quoted: { label: 'Quoted', color: 'info' },
  awaiting_payment: { label: 'Paying now', color: 'info' },
  awaiting_partner: { label: 'Waiting on a partner', color: 'warning' },
  confirmed: { label: 'Booked, balance to come', color: 'success' },
  balance_due: { label: 'Balance due', color: 'warning' },
  paid: { label: 'Paid', color: 'success' },
  completed: { label: 'Done', color: 'neutral' },
  cancelled: { label: 'Cancelled', color: 'neutral' },
  refunded: { label: 'Refunded', color: 'neutral' },
  expired: { label: 'Let go', color: 'neutral' }
}

// Kept to this file: other layers export addDays and cedis, and shared utils are auto-imported by name
const isoDay = (d: Date) => d.toISOString().slice(0, 10)
const plusDays = (day: string, n: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000))

/** When Today calls things late or near (the host's own, else System → Bookings, #657, #674): a quote request unanswered `quoteLateHours` is late (the PRD: nothing waits silently); balances show `balanceAheadDays` before they fall due */
export interface TodayRules { quoteLateHours: number, balanceAheadDays: number }

export interface TodayLine { label: string, asked: boolean, status: string, partnerDueAt: string | Date | null }
export interface TodayBooking {
  code: string
  status: string
  themeName: string
  onDate: string
  guests: number
  contactName: string
  totalPesewas: number | null
  /** Left to pay, as checkout asks for it (`whatIsLeft()`, #918) */
  leftPesewas: number
  balanceDueDate: string | null
  holdExpiresAt: string | Date | null
  quoteValidUntil: string | null
  createdAt: string | Date
  lines: TodayLine[]
}

export interface TodayItem {
  code: string
  title: string
  detail: string
  /** When it falls due, for sorting and the clock: an ISO time or day */
  due: string
  /** Past due: shown in red */
  late: boolean
}

export interface Today {
  partners: TodayItem[]
  quoteRequests: TodayItem[]
  quotesOut: TodayItem[]
  balances: TodayItem[]
  holds: TodayItem[]
  trips: TodayItem[]
  /** In-stay orders to do, and money to send back for one that couldn't be (#66, D311) */
  orders: Array<TodayItem & { item: string, owed: boolean, amountPesewas: number }>
  /** Guests waiting for a person on WhatsApp (#61, D302), added by the route for those who may answer */
  chats?: TodayItem[]
  /** How many are late across every list */
  late: number
}

const ms = (t: string | Date) => (typeof t === 'string' ? Date.parse(t) : t.getTime())
const iso = (t: string | Date) => (typeof t === 'string' ? new Date(t) : t).toISOString()

/** "3 h 20 min", "45 min", "2 days" */
export function staffSpan(minutes: number): string {
  const m = Math.abs(Math.round(minutes))
  if (m < 60) return `${m} min`
  if (m < 48 * 60) return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`
  return `${Math.round(m / 1440)} days`
}

/** GH₵ with two decimals; a dash for nothing */
export const staffCedis = (p: number | null | undefined) => p == null ? '—' : `GH₵${(p / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/**
 * What needs action, from the host's active bookings (the PRD's Today):
 * stops waiting on a partner with the time left, quote requests, quotes
 * out with their last day, balances coming due (within `balanceAheadDays`),
 * holds about to lapse, and today's and tomorrow's trips. Each list is
 * soonest first.
 */
export function todayLists(bookings: TodayBooking[], now: Date, rules: TodayRules, orders: Today['orders'] = []): Today {
  const t = now.getTime()
  const today = isoDay(now)
  const tomorrow = plusDays(today, 1)
  const out: Today = { partners: [], quoteRequests: [], quotesOut: [], balances: [], holds: [], trips: [], orders: [], late: 0 }
  for (const b of bookings) {
    const who = `${b.contactName} · ${b.guests} ${b.guests === 1 ? 'guest' : 'guests'} · ${b.onDate}`
    if (b.status === 'awaiting_partner') {
      for (const l of b.lines.filter(l => l.asked && l.status === 'requested' && l.partnerDueAt)) {
        const left = (ms(l.partnerDueAt!) - t) / 60_000
        out.partners.push({ code: b.code, title: l.label, detail: `${who} · ${left >= 0 ? `${staffSpan(left)} left` : `${staffSpan(left)} over: refunded in full when the sweep runs`}`, due: iso(l.partnerDueAt!), late: left < 0 })
      }
    }
    if (b.status === 'requested') {
      const waited = (t - ms(b.createdAt)) / 60_000
      out.quoteRequests.push({ code: b.code, title: b.themeName, detail: `${who} · ${waited < 1 ? 'asked just now' : `asked ${staffSpan(waited)} ago`}`, due: iso(b.createdAt), late: waited >= rules.quoteLateHours * 60 })
    }
    if (b.status === 'quoted' && b.quoteValidUntil) {
      out.quotesOut.push({ code: b.code, title: `${b.themeName} · ${staffCedis(b.totalPesewas)}`, detail: `${who} · ${b.quoteValidUntil === today ? 'last day to pay is today' : b.quoteValidUntil < today ? `past its last day (${b.quoteValidUntil}); it's being let go` : `pay by ${b.quoteValidUntil}`}`, due: b.quoteValidUntil, late: b.quoteValidUntil <= today })
    }
    if ((b.status === 'confirmed' || b.status === 'balance_due') && b.balanceDueDate && b.totalPesewas != null) {
      const left = b.leftPesewas
      if (left > 0 && b.balanceDueDate <= plusDays(today, rules.balanceAheadDays)) {
        const late = b.balanceDueDate < today
        out.balances.push({ code: b.code, title: `${staffCedis(left)} left`, detail: `${who} · ${late ? `was due ${b.balanceDueDate}` : `due ${b.balanceDueDate}`}`, due: b.balanceDueDate, late })
      }
    }
    if (b.status === 'awaiting_payment' && b.holdExpiresAt && ms(b.holdExpiresAt) > t) {
      out.holds.push({ code: b.code, title: `${b.themeName} · ${staffCedis(b.totalPesewas)}`, detail: `${who} · places let go in ${staffSpan((ms(b.holdExpiresAt) - t) / 60_000)}`, due: iso(b.holdExpiresAt), late: false })
    }
    if (BOOKED_STATUSES.has(b.status) && (b.onDate === today || b.onDate === tomorrow)) {
      const stops = b.lines.filter(l => !['cancelled', 'declined'].includes(l.status)).map(l => l.label)
      out.trips.push({ code: b.code, title: `${b.onDate === today ? 'Today' : 'Tomorrow'} · ${b.themeName}`, detail: `${who} · ${stops.join(', ')}`, due: b.onDate, late: false })
    }
  }
  for (const list of [out.partners, out.quoteRequests, out.quotesOut, out.balances, out.holds, out.trips]) list.sort((a, b) => a.due.localeCompare(b.due) || a.code.localeCompare(b.code))
  out.orders = [...orders].sort((a, b) => Number(b.owed) - Number(a.owed) || a.due.localeCompare(b.due))
  out.late = [out.partners, out.quoteRequests, out.quotesOut, out.balances, out.orders].reduce((n, l) => n + l.filter(i => i.late).length, 0)
  return out
}

/** wa.me link to a guest with a message ready to send; null without a usable number */
export function guestWhatsApp(phone: string | null | undefined, text: string): string | null {
  const digits = (phone ?? '').replace(/[^\d]/g, '')
  if (digits.length < 9) return null
  // Ghana numbers are stored as +233…; a local 0… number becomes 233…
  const intl = digits.startsWith('0') ? `233${digits.slice(1)}` : digits
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`
}

export interface StaffQuoteLine { product: string, label: string, units: number | null, unitPricePesewas: number | null, amountPesewas: number | null, /** A stay's nights by rate (#209) */ nightRates?: Array<{ rate: 'weekday' | 'weekend' | 'peak', nights: number, unitPricePesewas: number }> | null }

/**
 * The quote builder's starting price for each stop, in pesewas: what the
 * last quote said, else the catalogue's price for the booked units, else
 * nothing (Josh types it).
 */
export function quotePrefill(lines: StaffQuoteLine[]): Record<string, number | null> {
  // An airport pick-up has a line per arrival (#540): its stop is priced as one, the lines added up
  const out: Record<string, number | null> = {}
  for (const l of lines) {
    const own = l.amountPesewas ?? (l.unitPricePesewas != null && l.units != null ? l.unitPricePesewas * l.units : null)
    out[l.product] = l.product in out ? (out[l.product] == null || own == null ? null : out[l.product]! + own) : own
  }
  return out
}

/**
 * One stop a quote row (#540): a pick-up's arrivals priced together, with
 * their units added up and how many arrivals there are.
 */
export function quoteRows(lines: StaffQuoteLine[]): Array<StaffQuoteLine & { arrivals: number }> {
  const out = new Map<string, StaffQuoteLine & { arrivals: number }>()
  for (const l of lines) {
    const was = out.get(l.product)
    if (!was) out.set(l.product, { ...l, arrivals: 1 })
    else out.set(l.product, { ...was, units: was.units != null && l.units != null ? was.units + l.units : null, amountPesewas: was.amountPesewas != null && l.amountPesewas != null ? was.amountPesewas + l.amountPesewas : null, arrivals: was.arrivals + 1 })
  }
  return [...out.values()]
}

/**
 * Shares a stop's quoted amount between its lines (#540): by their units
 * (cars), evenly when none say, in whole pesewas that add up to the amount
 * exactly; any pesewas over go to the first lines. A flight that shares
 * another's cars (#737) has none, so no part of the price.
 */
export function shareAmount(amount: number, units: Array<number | null>): number[] {
  if (units.length <= 1) return [amount]
  const w = units.every(u => u != null) && units.some(u => u! > 0) ? units as number[] : units.map(() => 1)
  const sum = w.reduce((n, x) => n + x, 0)
  const parts = w.map(x => Math.floor(amount * x / sum))
  let left = amount - parts.reduce((n, x) => n + x, 0)
  for (let i = 0; left > 0; i = (i + 1) % parts.length) {
    if (!w[i]) continue
    parts[i]!++
    left--
  }
  return parts
}

/**
 * The quote's last day by default: a week from today, never after the trip,
 * and today when the trip is today.
 */
export function defaultValidUntil(tripDate: string, today: string): string {
  const week = plusDays(today, 7)
  return week < tripDate ? week : (tripDate < today ? today : tripDate)
}

/** Audit details staff may read: never a contact, even if one slipped in */
export function safeDetails(details: string | null): Record<string, unknown> | null {
  if (!details) return null
  try {
    const o = JSON.parse(details)
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null
    return Object.fromEntries(Object.entries(o).filter(([k]) => !/contact|phone|email|name/i.test(k)))
  }
  catch {
    return null
  }
}

/** What a failed $fetch says: its status and the server's message */
export function fetchProblem(e: unknown): { status: number | undefined, message: string } {
  const err = e as { statusCode?: number, data?: { statusMessage?: string }, statusMessage?: string, message?: string } | null
  return { status: err?.statusCode, message: err?.data?.statusMessage ?? err?.statusMessage ?? err?.message ?? 'Something went wrong' }
}

/** Home's chart grouping (the period picker's values) */
export type HomePeriod = 'daily' | 'weekly' | 'monthly'

/** The day a payment falls in, by Ghana's clock (GMT all year) */
const bucketStart = (day: string, period: HomePeriod): string => {
  if (period === 'daily') return day
  if (period === 'monthly') return `${day.slice(0, 7)}-01`
  // Weeks start on Monday
  const d = new Date(`${day}T00:00:00Z`)
  return plusDays(day, -((d.getUTCDay() + 6) % 7))
}

/**
 * Money collected per day, week or month from `from` to `to` (both included),
 * every bucket present even when nothing came in, oldest first (#45).
 */
export function revenueBuckets(payments: Array<{ paidAt: string | Date, amountPesewas: number }>, from: string, to: string, period: HomePeriod): Array<{ date: string, pesewas: number }> {
  const out = new Map<string, number>()
  for (let day = from; day <= to; day = plusDays(day, 1)) out.set(bucketStart(day, period), 0)
  for (const p of payments) {
    const day = iso(p.paidAt).slice(0, 10)
    if (day < from || day > to) continue
    const key = bucketStart(day, period)
    out.set(key, (out.get(key) ?? 0) + p.amountPesewas)
  }
  return [...out].map(([date, pesewas]) => ({ date, pesewas }))
}

/** The same number of days just before a range, for the cards' change against last time */
export function previousRange(from: string, to: string): { from: string, to: string } {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  return { from: plusDays(from, -days), to: plusDays(from, -1) }
}

/** Change against last time in whole percent; null when there was nothing to compare with */
export function changePercent(now: number, before: number): number | null {
  return before > 0 ? Math.round((now - before) / before * 100) : null
}
