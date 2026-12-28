/**
 * Checks on a stay's weekend and peak rates (#209, D313), for the back office
 * and the server. Kept apart from `stayRates.ts`, which the planner and the
 * booking box download (#1166).
 */
import { PEAK_DATES_LIST, type PeakDates } from './stayRates'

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
