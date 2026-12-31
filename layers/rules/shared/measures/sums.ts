/**
 * The sums behind the measures the rules test (#1087, D431), pure so they are
 * unit-tested: dates, shares, and how a refund is shared over a booking's
 * stops. Days are Accra's (GMT). Integer pesewas; a share is in hundredths of
 * a percent (2000 is 20%). Kept out of shared/utils: Nuxt would give these short
 * names to every file.
 */
import { addDays } from '../../../catalogue/shared/utils/stayDates'

export type MeasureUnit = 'bp' | 'pesewas' | 'count' | 'days' | 'hours' | 'hundredths'

/** Why a measure has no value. Never 0 instead: nothing sold and nothing kept aren't the same */
export const WHY_NOT = {
  no_sales: 'Nothing was sold in these dates',
  refunds_over_sales: 'More went back than came in in these dates',
  no_margin: 'Nothing was left over to compare it with',
  no_limit: 'It owes, and has no credit limit any more',
  forgotten: 'The people on these trips have been forgotten, so nobody can say',
  no_guests: 'No guest or company booked in these dates',
  no_trips: 'No trip of this kind in these dates',
  no_stops: 'No partner\'s stop in these dates',
  no_asks: 'No partner was asked in these dates',
  no_ratings: 'No ratings yet',
  no_quotes: 'No quote was sent in these dates',
  nothing_on_sale: 'Nothing is on sale',
  no_companies: 'No company has credit',
  no_bookings: 'Money was spent and no booking came of it',
  no_costs: 'There were no costs in these months',
  needs_costs: 'Waits for a month\'s fixed costs to be entered',
  needs_cash: 'Waits for a cash balance to be entered',
  needs_spend: 'Waits for a day\'s ad spend to be entered',
  few_bookings: 'Too few bookings of this product yet to say what one leaves us',
  no_product: 'The product it sold isn\'t there any more',
  switched_off: 'It is switched off',
  not_tested: 'No run of its tests with this AI model is on file',
  no_incidents: 'Nothing has gone wrong today',
  no_tips: 'No tip to say it of',
  nothing_tried: 'Nothing was tried in person in these dates',
  no_scout_pay: 'Scouts\' pay wasn\'t all worked out by the app in these dates',
  no_packs: 'No scout\'s first pack was settled in these dates',
  no_risks: 'No risk is open',
  no_papers: 'No licence, registration or filing is listed',
  no_date: 'It needs a date',
  replies_off: 'Replies to ratings are switched off, in System → Bookings',
  none_waiting: 'Nobody waits for an answer',
  not_built: 'Waits for a part of the app that isn\'t built yet',
  not_kept: 'The app doesn\'t keep this',
  a_block: 'The code stops it, so there is nothing to count'
} as const
export type WhyNot = keyof typeof WHY_NOT

export interface Worked { part: string, unit: MeasureUnit, value: number | null, top?: number, bottom?: number, why?: WhyNot }

/** A day that is on the calendar: 2027-02-30 isn't */
export const realDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && addDays(d, 0) === d
/**
 * How far back the measures look whose name doesn't say (R14's time to send,
 * R8, R18, R20, R29, R34): part of what each one is, as 30d is of kept_share_30d. A
 * different length would be a different measure, and its series would jump.
 */
export const LOOKS_BACK = { answers: 90, paid: 30, quotes: 30, asked: 30, refused: 30, won: 30 }
/** Month ends worked out again each night, beyond the days the settings say, so a year of months stays equal to Reports */
export const MONTH_ENDS_AGAIN = 12

export interface Dates { from: string, to: string }
/** The last `n` days, `day` included */
export const lastDays = (day: string, n: number): Dates => ({ from: addDays(day, 1 - n), to: day })
const monthDay = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()))).toISOString().slice(0, 10)
/** The last `n` months, `day` included: to 30 November, twelve are 1 December to 30 November */
export function lastMonths(day: string, n: number): Dates {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return { from: addDays(monthDay(y, m - 1 - n, d), 1), to: day }
}
export const monthOf = (day: string) => day.slice(0, 7)
/** The month up to `day` */
export const monthSoFar = (day: string): Dates => ({ from: `${monthOf(day)}-01`, to: day })
export const isMonthEnd = (day: string) => monthOf(addDays(day, 1)) !== monthOf(day)
/** The last `n` whole months that had ended by the end of `day` */
export function wholeMonths(day: string, n: number): Dates {
  const to = isMonthEnd(day) ? day : addDays(`${monthOf(day)}-01`, -1)
  const [y, m] = to.split('-').map(Number) as [number, number]
  return { from: monthDay(y, m - n, 1), to }
}
/** The last quarter that had ended by the end of `day` */
export function lastQuarter(day: string): Dates {
  let last = wholeMonths(day, 1)
  while (Number(last.to.slice(5, 7)) % 3) last = wholeMonths(addDays(last.from, -1), 1)
  return wholeMonths(last.to, 3)
}

export const no = (part: string, unit: MeasureUnit, why: WhyNot): Worked => ({ part, unit, value: null, why })
export const is = (part: string, unit: MeasureUnit, value: number): Worked => ({ part, unit, value })
/** A share, with what it is of. None when there is nothing to take it of; `over` says why when there is something and it can't be (more refunded than came in), and what it was of stays */
export const share = (part: string, top: number, bottom: number, why: WhyNot, over: WhyNot = why): Worked =>
  bottom > 0 ? { part, unit: 'bp', value: Math.round(top * 10_000 / bottom), top, bottom } : bottom < 0 || top !== 0 ? { ...no(part, 'bp', over), top, bottom } : no(part, 'bp', why)

/** Each one's share of a total, and the largest as the whole */
export function sharesOf(prefix: string, amounts: Map<string, number>, total: number, why: WhyNot, over: WhyNot = why): Worked[] {
  const each = [...amounts].filter(([, n]) => n > 0).map(([id, n]) => share(`${prefix}:${id}`, n, total, why))
  if (total <= 0) return [no('', 'bp', amounts.size ? over : why)]
  const most = each.reduce((a, b) => (b.value ?? 0) > (a?.value ?? -1) ? b : a, undefined as Worked | undefined)
  return [most ? { ...most, part: '' } : share('', 0, total, why), ...each]
}

/** One booking's money in some dates, and its stops as priced */
export interface StopMoney { partner: string | null, amountPesewas: number, is: 'on' | 'declined' | 'off' }
export interface BookingMoney { /** The guest changed their mind: no partner's doing */ byGuest: boolean, takenPesewas: number, refundedPesewas: number, stops: StopMoney[] }

/**
 * What guests paid for each partner's stops and got back for them. A payment
 * is shared over the booking's stops by price. A refund goes to whoever it was
 * about: the stops their partner said no to, or never answered, alone (a no
 * ends the whole booking, and the others did nothing); else those taken off;
 * else all of them (a goodwill, or the day called off). One for a guest who
 * changed their mind counts against nobody. A host's own stop takes its part
 * and belongs to no partner.
 */
export function refundsByPartner(bookings: BookingMoney[]): Map<string, { takenPesewas: number, refundedPesewas: number }> {
  const out = new Map<string, { takenPesewas: number, refundedPesewas: number }>()
  const spread = (amount: number, stops: StopMoney[], key: 'takenPesewas' | 'refundedPesewas') => {
    const all = stops.reduce((n, s) => n + s.amountPesewas, 0)
    if (amount <= 0 || all <= 0) return
    for (const s of stops) {
      if (!s.partner) continue
      const had = out.get(s.partner) ?? { takenPesewas: 0, refundedPesewas: 0 }
      had[key] += amount * s.amountPesewas / all
      out.set(s.partner, had)
    }
  }
  for (const b of bookings) {
    const priced = (is: StopMoney['is']) => b.stops.filter(s => s.is === is && s.amountPesewas > 0)
    const [declined, off] = [priced('declined'), priced('off')]
    spread(b.takenPesewas, b.stops, 'takenPesewas')
    if (!b.byGuest) spread(b.refundedPesewas, declined.length ? declined : off.length ? off : b.stops, 'refundedPesewas')
  }
  return new Map([...out].map(([k, v]) => [k, { takenPesewas: Math.round(v.takenPesewas), refundedPesewas: Math.round(v.refundedPesewas) }]))
}

/** The kind of trip R8 has a limit for, the first that fits: a company's, a hunt, a group's plan, one with nights, a day out */
export type TripKind = 'company_day' | 'hunt' | 'group_trip' | 'weekend' | 'day_out'
export const tripKind = (b: { company: boolean, hunt: boolean, group: boolean, nights: number | null }): TripKind =>
  b.company ? 'company_day' : b.hunt ? 'hunt' : b.group ? 'group_trip' : (b.nights ?? 0) > 0 ? 'weekend' : 'day_out'

/** A value as a person reads it */
export function measureWords(w: Pick<Worked, 'value' | 'unit' | 'why'>): string {
  if (w.value == null) return w.why ? WHY_NOT[w.why] : 'No value'
  const n = w.value
  if (w.unit === 'bp') return `${(n / 100).toFixed(1)}%`
  if (w.unit === 'pesewas') return `GH₵${(n / 100).toLocaleString('en-GB', { maximumFractionDigits: 0 })}`
  if (w.unit === 'hundredths') return (n / 100).toFixed(2)
  return w.unit === 'count' ? n.toLocaleString('en-GB') : `${n} ${n === 1 ? w.unit.slice(0, -1) : w.unit}`
}
