import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { addDays, arrivalFor, defaultStartDate, nextWeekday, startDayOf, stayRange } from '../../../layers/catalogue/shared/utils/stayDates'
import { DECK_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'

const NAMED = ['business-trip', 'romantic-weekend', 'funeral-weekend']

describe('each occasion\'s default day (#167)', () => {
  // Wednesday 2 December 2026: three days on is Saturday the 5th
  it('starts a business trip midweek, the two-night weekends on a Friday and the rest on a Saturday', () => {
    expect(defaultStartDate('business-trip', '2026-12-02')).toBe('2026-12-08') // Tuesday
    expect(defaultStartDate('romantic-weekend', '2026-12-02')).toBe('2026-12-11') // Friday
    expect(defaultStartDate('lake-day-out', '2026-12-02')).toBe('2026-12-05')
    expect(defaultStartDate(undefined, '2026-12-02')).toBe('2026-12-05')
  })
  it('never starts sooner than three days from today', () => {
    for (const slug of [...NAMED, 'lake-day-out']) {
      for (let i = 0; i < 14; i++) {
        const today = addDays('2026-12-01', i)
        const d = defaultStartDate(slug, today)
        expect(d >= addDays(today, 3) && d <= addDays(today, 9)).toBe(true)
        expect(new Date(`${d}T00:00:00Z`).getUTCDay()).toBe(startDayOf(slug))
      }
    }
  })
  it('names only occasions that are seeded', () => {
    const slugs = (JSON.parse(readFileSync('seeds/themes.json', 'utf8')).themes as Array<{ slug: string }>).map(t => t.slug)
    expect(NAMED.filter(s => !slugs.includes(s))).toEqual([])
  })
  it('follows System → Planner (#661, D275)', () => {
    // Wednesday 2 December 2026
    expect(defaultStartDate('business-trip', '2026-12-02', { ...DECK_DEFAULTS, businessTripStart: '4' })).toBe('2026-12-10') // Thursday
    expect(defaultStartDate('lake-day-out', '2026-12-02', { ...DECK_DEFAULTS, otherStart: '0' })).toBe('2026-12-06') // Sunday
  })
})

describe('stay dates (#196)', () => {
  it('finds weekdays and adds days', () => {
    expect(nextWeekday('2026-12-02', 6)).toBe('2026-12-05')
    expect(nextWeekday('2026-12-05', 6)).toBe('2026-12-05')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('answers When are you coming? from today, never today itself', () => {
    // Wednesday 2 December 2026
    expect(arrivalFor('this-weekend', '2026-12-02')).toBe('2026-12-05')
    expect(arrivalFor('next-weekend', '2026-12-02')).toBe('2026-12-12')
    expect(arrivalFor('midweek', '2026-12-02')).toBe('2026-12-08')
    // On a Saturday, this weekend is next Saturday (tomorrow at the earliest)
    expect(arrivalFor('this-weekend', '2026-12-05')).toBe('2026-12-12')
    // On a Monday, midweek is tomorrow
    expect(arrivalFor('midweek', '2026-12-07')).toBe('2026-12-08')
  })

  it('reads the stay as from and to', () => {
    expect(stayRange('2026-12-05', 1)).toBe('Sat 5 to Sun 6 Dec')
    expect(stayRange('2026-12-04', 2)).toBe('Fri 4 to Sun 6 Dec')
    expect(stayRange('2026-12-30', 3)).toBe('Wed 30 Dec to Sat 2 Jan')
  })
})
