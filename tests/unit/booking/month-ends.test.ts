/**
 * #1308: what "so many months on" is from a month's end (docs/code/55, Month
 * ends). The dates below were worked out by Postgres, not by these helpers.
 * Every helper that counts in months is run here: add a new one.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { goesOn } from '../../../layers/activity/shared/utils/activityRules'
import { ghanaToday } from '../../../layers/booking/shared/utils/cancel'
import { cardTerms, DEFAULT_CODE_SETTINGS } from '../../../layers/booking/shared/utils/codes'
import { lastCardDay } from '../../../layers/booking/shared/utils/corporate'
import { memoryExpired, memoryKeptUntil, oldEnough, retentionCutoff } from '../../../layers/booking/shared/utils/retention'
import { prospectKeptUntil } from '../../../layers/field/shared/utils/prospectKept'
import { lastMonths } from '../../../layers/rules/shared/measures/sums'
import { monthsOn } from '../../../layers/rules/shared/utils/riskRegister'

const card = (day: string, validMonths: number) => cardTerms(day, { ...DEFAULT_CODE_SETTINGS.giftCards, validMonths }).validUntil
const dayAfter = (day: string, n = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const days = (from: string, to: string) => Array.from({ length: (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 }, (_, i) => dayAfter(from, i))

/** [the day, 1 month on, 6, 12, 13, and 13 months back] */
const ENDS = [
  ['2027-01-31', '2027-02-28', '2027-07-31', '2028-01-31', '2028-02-29', '2025-12-31'],
  ['2027-02-28', '2027-03-28', '2027-08-28', '2028-02-28', '2028-03-28', '2026-01-28'],
  ['2027-03-31', '2027-04-30', '2027-09-30', '2028-03-31', '2028-04-30', '2026-02-28'],
  ['2027-04-30', '2027-05-30', '2027-10-30', '2028-04-30', '2028-05-30', '2026-03-30'],
  ['2027-05-31', '2027-06-30', '2027-11-30', '2028-05-31', '2028-06-30', '2026-04-30'],
  ['2027-06-30', '2027-07-30', '2027-12-30', '2028-06-30', '2028-07-30', '2026-05-30'],
  ['2027-07-31', '2027-08-31', '2028-01-31', '2028-07-31', '2028-08-31', '2026-06-30'],
  ['2027-08-31', '2027-09-30', '2028-02-29', '2028-08-31', '2028-09-30', '2026-07-31'],
  ['2027-09-30', '2027-10-30', '2028-03-30', '2028-09-30', '2028-10-30', '2026-08-30'],
  ['2027-10-31', '2027-11-30', '2028-04-30', '2028-10-31', '2028-11-30', '2026-09-30'],
  ['2027-11-30', '2027-12-30', '2028-05-30', '2028-11-30', '2028-12-30', '2026-10-30'],
  ['2027-12-31', '2028-01-31', '2028-06-30', '2028-12-31', '2029-01-31', '2026-11-30']
] as const

describe('sold, or over, on this day (the clock pinned)', () => {
  afterEach(() => { vi.useRealTimers() })

  // [today, a card of 6 months sold today, a trip that ends today kept 13 months]
  it.each([
    ['2027-01-29', '2027-07-29', '2028-02-29'],
    ['2027-01-30', '2027-07-30', '2028-02-29'],
    ['2027-01-31', '2027-07-31', '2028-02-29'],
    ['2026-12-31', '2027-06-30', '2028-01-31']
  ])('%s: a card ends %s, an album is kept to %s', (today, ends, kept) => {
    for (const time of ['00:00:00.000Z', '23:59:59.999Z']) {
      vi.useFakeTimers({ now: new Date(`${today}T${time}`) })
      expect(card(ghanaToday(), 6)).toBe(ends)
      expect(memoryKeptUntil(ghanaToday(), 13)).toBe(kept)
    }
  })

  it('31 December 2026, as the nightly test met it: a trip that ended on 30 November 2025 was kept to the 30th, one a day later is still kept', () => {
    vi.useFakeTimers({ now: new Date('2026-12-31T08:06:30Z') })
    expect(memoryKeptUntil('2025-11-30', 13)).toBe('2026-12-30')
    expect(memoryExpired('2025-11-30', ghanaToday(), 13)).toBe(true)
    expect(memoryExpired('2025-12-01', ghanaToday(), 13)).toBe(false)
  })
})

describe('every month end of a year', () => {
  it.each(ENDS)('%s', (day, one, six, twelve, thirteen, back) => {
    const on = [[1, one], [6, six], [12, twelve], [13, thirteen]] as const
    for (const [n, want] of on) {
      expect(card(day, n), `a card of ${n} months`).toBe(want)
      expect(memoryKeptUntil(day, n), `an album kept ${n}`).toBe(want)
      expect(prospectKeptUntil({ status: 'found', last: new Date(`${day}T18:00:00Z`) }, { prospectMonths: n, prospectNoMonths: 1 }), `a prospect kept ${n}`).toBe(want)
      // Kept through its last day, gone the day after
      expect(memoryExpired(day, want, n)).toBe(false)
      expect(memoryExpired(day, dayAfter(want), n)).toBe(true)
      // A rate card runs to the day before its twin, or to the month's end when it has none
      expect(lastCardDay(day, n), `a rate card of ${n}`).toBe(want.slice(8) === day.slice(8) ? dayAfter(want, -1) : want)
      // A paper that falls due on a month's last day stays on the last day
      expect(monthsOn(day, n), `a paper every ${n}`).toBe(monthEnd(want))
      // The log may go only once the months are over, never a day early
      expect(goesOn(day, n).toISOString().slice(0, 10) > want, `the log after ${n}`).toBe(true)
    }
    expect(retentionCutoff(day, 13)).toBe(back)
    expect(lastMonths(day, 13).from).toBe(dayAfter(back))
  })
})

/** The last day of a day's month */
function monthEnd(day: string): string {
  let d = day
  while (dayAfter(d).slice(0, 7) === d.slice(0, 7)) d = dayAfter(d)
  return d
}

describe('counted back and counted on agree, every day of four years', () => {
  const today = days('2027-01-01', '2030-12-31')

  it('nothing whose months are over is missed by the first look, which counts back', () => {
    for (const months of [13, 24]) {
      expect(today.filter((t) => {
        // The latest trip that is over today: the first look must take it in
        const over = days(dayAfter(retentionCutoff(t, months), -4), dayAfter(retentionCutoff(t, months), 4)).filter(d => memoryExpired(d, t, months)).at(-1)!
        return over > retentionCutoff(t, months)
      })).toEqual([])
    }
  })

  it('a guest is never forgotten before their months are over', () => {
    for (const months of [12, 13, 24]) {
      expect(today.filter((t) => {
        const near = days(dayAfter(retentionCutoff(t, months), -4), dayAfter(retentionCutoff(t, months), 4))
        return near.some(d => oldEnough([{ day: d, live: false, months }], t) && !memoryExpired(d, t, months))
      })).toEqual([])
    }
  })
})
