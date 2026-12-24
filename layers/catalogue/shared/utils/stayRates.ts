/**
 * Weekday, weekend and peak rates for a stay (#209, D313). Pure and shared by
 * the server and the back office; unit-tested in
 * tests/unit/catalogue/stay-rates.test.ts.
 *
 * - Every night of a stay is one of three: peak when its date is in the
 *   stay's peak dates, else weekend when its weekday is one of the stay's
 *   weekend nights (Friday and Saturday unless changed), else weekday. A
 *   night belongs to the date it starts on: Friday night is Friday.
 * - The product's own rate is the weekday rate. A weekend or peak rate left
 *   out means those nights cost the weekday rate (peak dates fall back to the
 *   weekend rate on weekend nights).
 * - A weekend or peak price is never below the weekday price, so the
 *   weekday price is always the "from" price a page may show.
 */
import { formatDate } from './intlFormat'

export type NightRate = 'weekday' | 'weekend' | 'peak'

/** Peak dates: the first and last night of each run, both included */
export interface PeakDates {
  from: string
  to: string
  /** What it is, for the back office and the guest: "Christmas and New Year" */
  name: string
}

/** A stay's rates as the quote engine reads them: guest prices, never net rates */
export interface StayRates {
  /** 0 = Sunday … 6 = Saturday */
  weekendNights: number[]
  weekendPricePesewas: number | null
  peakPricePesewas: number | null
  peakDates: PeakDates[]
  /** The fewest nights for an arrival on a peak night; null for the stay's usual */
  peakMinNights: number | null
}

/** Nights at one rate on a quote's line */
export interface NightRateGroup {
  rate: NightRate
  /** Nights, not room nights */
  nights: number
  unitPricePesewas: number
}

/** Friday and Saturday nights: the default, a setting per stay (D267) */
export const DEFAULT_WEEKEND_NIGHTS = [5, 6]
/** Runs of peak dates one stay may have: the size of the list, not a business rule */
export const PEAK_DATES_LIST = 40

export const NIGHT_RATE_WORDS: Record<NightRate, string> = { weekday: 'Weekday', weekend: 'Weekend', peak: 'Peak' }

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

export const peakOn = (rates: Pick<StayRates, 'peakDates'>, date: string): PeakDates | null => rates.peakDates.find(p => p.from <= date && date <= p.to) ?? null

/** Which rate a night takes: only rates that are set count, so a stay with no weekend rate has no weekend nights */
export function nightRateOn(rates: Pick<StayRates, 'weekendNights' | 'peakDates'> & { weekend: boolean, peak: boolean }, date: string): NightRate {
  if (rates.peak && peakOn(rates, date)) return 'peak'
  return rates.weekend && rates.weekendNights.includes(weekdayOf(date)) ? 'weekend' : 'weekday'
}

const has = (r: StayRates) => ({ weekendNights: r.weekendNights, peakDates: r.peakDates, weekend: r.weekendPricePesewas != null, peak: r.peakPricePesewas != null })

const ORDER: NightRate[] = ['weekday', 'weekend', 'peak']

/** The nights of a stay by rate, weekday first; one group when every night costs the same rate */
export function nightGroups(weekdayPricePesewas: number, rates: StayRates | null | undefined, dates: string[]): NightRateGroup[] {
  const price = (r: NightRate) => r === 'peak' ? rates!.peakPricePesewas! : r === 'weekend' ? rates!.weekendPricePesewas! : weekdayPricePesewas
  const count = new Map<NightRate, number>()
  for (const d of dates) {
    const r = rates ? nightRateOn(has(rates), d) : 'weekday'
    count.set(r, (count.get(r) ?? 0) + 1)
  }
  return ORDER.filter(r => count.has(r)).map(r => ({ rate: r, nights: count.get(r)!, unitPricePesewas: price(r) }))
}

/** What one room costs for those nights */
export const nightsTotal = (groups: Pick<NightRateGroup, 'nights' | 'unitPricePesewas'>[]) => groups.reduce((n, g) => n + g.nights * g.unitPricePesewas, 0)

/** "1 weekday night × GH₵704 + 2 weekend nights × GH₵880"; null when one rate covers every night at the weekday price */
export function nightRateWords(groups: NightRateGroup[] | null | undefined, cedis: (p: number) => string | null): string | null {
  if (!groups?.length || (groups.length === 1 && groups[0]!.rate === 'weekday')) return null
  return groups.map(g => `${g.nights} ${g.rate} ${g.nights === 1 ? 'night' : 'nights'} × ${cedis(g.unitPricePesewas)}`).join(' + ')
}

const todayIso = () => new Date().toISOString().slice(0, 10)

/** Whether a stay's price changes by night, so a page says "from": a weekend price, or a peak price with dates still to come */
export const priceVaries = (p: { weekendGuestPricePesewas?: number | null, peakGuestPricePesewas?: number | null, peakDates?: PeakDates[] | null }, today = todayIso()) =>
  p.weekendGuestPricePesewas != null || (p.peakGuestPricePesewas != null && (p.peakDates ?? []).some(d => d.to >= today))

/** The product's columns as the quote engine reads them; null for a product with one price */
export function stayRatesOf(p: { priceBasis: string | null, weekendNights: number[] | null, weekendGuestPricePesewas: number | null, peakGuestPricePesewas: number | null, peakDates: PeakDates[] | null, peakMinNights: number | null }): StayRates | null {
  if (p.priceBasis !== 'night') return null
  if (p.weekendGuestPricePesewas == null && p.peakGuestPricePesewas == null && !(p.peakMinNights && p.peakDates?.length)) return null
  return {
    weekendNights: p.weekendNights ?? DEFAULT_WEEKEND_NIGHTS,
    weekendPricePesewas: p.weekendGuestPricePesewas,
    peakPricePesewas: p.peakGuestPricePesewas,
    peakDates: p.peakDates ?? [],
    peakMinNights: p.peakMinNights
  }
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const listWords = (w: string[]) => w.length <= 1 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`
/** "Friday and Saturday nights", Monday first */
export const weekendWords = (nights: number[]) => `${listWords([...nights].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(d => DAYS[d]!))} nights`

/** The rates a guest page lists: each with when it applies and its price a night; empty with one price. Peak dates already past are left out */
export function rateRows(weekdayPricePesewas: number | null, rates: StayRates | null | undefined, today: string): Array<{ rate: NightRate, when: string, pricePesewas: number, dates?: PeakDates[] }> {
  if (weekdayPricePesewas == null || !rates) return []
  const rows: Array<{ rate: NightRate, when: string, pricePesewas: number, dates?: PeakDates[] }> = []
  if (rates.weekendPricePesewas != null) rows.push({ rate: 'weekend', when: weekendWords(rates.weekendNights), pricePesewas: rates.weekendPricePesewas })
  const dates = rates.peakDates.filter(p => p.to >= today)
  if (rates.peakPricePesewas != null && dates.length) rows.push({ rate: 'peak', when: 'Peak dates', pricePesewas: rates.peakPricePesewas, dates })
  return rows.length ? [{ rate: 'weekday', when: rates.weekendPricePesewas != null ? 'Other nights' : 'Most nights', pricePesewas: weekdayPricePesewas }, ...rows] : []
}

const dayText = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
/** "Easter, 26 Mar 2027 to 28 Mar 2027": the first and last night */
export const peakDatesLine = (d: PeakDates) => `${d.name}, ${dayText(d.from)}${d.to === d.from ? '' : ` to ${dayText(d.to)}`}`
/** Runs of peak dates in one line: the next four, and how many more */
export const peakDatesText = (dates: PeakDates[]) => `${dates.slice(0, 4).map(peakDatesLine).join('; ')}${dates.length > 4 ? `; and ${dates.length - 4} more` : ''}`

const ISO = /^\d{4}-\d{2}-\d{2}$/
const isDay = (d: unknown): d is string => typeof d === 'string' && ISO.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d

/** Peak dates as sent, checked: real dates in order, a name, none overlapping; sorted by date */
export function cleanPeakDates(raw: unknown): { dates: PeakDates[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'Send the peak dates as a list.' }
  if (raw.length > PEAK_DATES_LIST) return { error: `At most ${PEAK_DATES_LIST} runs of peak dates.` }
  const dates: PeakDates[] = []
  for (const r of raw as Array<Record<string, unknown>>) {
    if (!isDay(r?.from) || !isDay(r?.to)) return { error: 'Each run of peak dates needs a first and a last night.' }
    if (r.to < r.from) return { error: `The peak dates from ${r.from} end before they start.` }
    const name = typeof r.name === 'string' ? r.name.trim().replace(/\s+/g, ' ') : ''
    if (name.length < 2 || name.length > 60) return { error: 'Name each run of peak dates, in 2 to 60 characters (guests see it).' }
    dates.push({ from: r.from, to: r.to, name })
  }
  dates.sort((a, b) => a.from.localeCompare(b.from))
  const clash = dates.find((d, i) => i > 0 && d.from <= dates[i - 1]!.to)
  if (clash) return { error: `${clash.name} overlaps the peak dates before it.` }
  return { dates }
}

/** Weekend nights as sent, checked: one to six different nights (all seven would leave no weekday rate) */
export function cleanWeekendNights(raw: unknown): { nights: number[] } | { error: string } {
  const nights = Array.isArray(raw) ? [...new Set(raw)] : []
  if (!nights.length || nights.length > 6 || nights.some(n => !Number.isInteger(n) || (n as number) < 0 || (n as number) > 6)) return { error: 'Choose one to six weekend nights.' }
  return { nights: (nights as number[]).sort((a, b) => a - b) }
}

/** Why the rates don't fit together, in plain words, or null. Guest prices, worked out by the pricing engine */
export function stayRatesProblem(p: { weekday: number | null, weekend: number | null, peak: number | null, peakDates: PeakDates[] }): string | null {
  if (p.weekday == null && (p.weekend != null || p.peak != null)) return 'Enter the weekday rate first.'
  if (p.weekend != null && p.weekend < p.weekday!) return 'The weekend price is below the weekday price. Put the lower rate as the weekday rate and choose which nights cost more.'
  if (p.peak != null && p.peak < Math.max(p.weekday!, p.weekend ?? 0)) return 'The peak price is below the weekday or weekend price.'
  if (p.peak != null && !p.peakDates.length) return 'Add the dates the peak rate is for.'
  return null
}
