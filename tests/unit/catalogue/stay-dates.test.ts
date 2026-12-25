import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { addDays, arrivalFor, defaultStartDate, nextWeekday, stayRange } from '../../../layers/catalogue/shared/utils/stayDates'
import { startDayOf } from '../../../layers/themes/shared/utils/startDay'

const seeded = JSON.parse(readFileSync('seeds/themes.json', 'utf8')).themes as Array<{ slug: string, startDay?: number }>

describe('each occasion\'s default day (#167, #679)', () => {
  // Wednesday 2 December 2026: three days on is Saturday the 5th
  it('starts on the theme\'s own day, and on a Saturday where it says none', () => {
    expect(defaultStartDate(2, '2026-12-02')).toBe('2026-12-08') // Tuesday
    expect(defaultStartDate(5, '2026-12-02')).toBe('2026-12-11') // Friday
    expect(defaultStartDate(0, '2026-12-02')).toBe('2026-12-06') // Sunday, not "none"
    for (const none of [undefined, null, 7, -1, 1.5]) expect(defaultStartDate(none, '2026-12-02')).toBe('2026-12-05')
  })
  it('never starts sooner than three days from today', () => {
    for (let day = 0; day < 7; day++) {
      for (let i = 0; i < 14; i++) {
        const today = addDays('2026-12-01', i)
        const d = defaultStartDate(day, today)
        expect(d >= addDays(today, 3) && d <= addDays(today, 9)).toBe(true)
        expect(new Date(`${d}T00:00:00Z`).getUTCDay()).toBe(day)
      }
    }
  })
  it('the seeded occasions keep the days they had: a business trip on a Tuesday, the two-night weekends on a Friday, the rest on a Saturday', () => {
    expect(seeded.filter(t => startDayOf(t.startDay) !== 6).map(t => [t.slug, t.startDay]).sort()).toEqual([['business-trip', 2], ['funeral-weekend', 5], ['romantic-weekend', 5]])
  })
})

describe('stay dates (#196)', () => {
  it('finds weekdays and adds days', () => {
    expect(nextWeekday('2026-12-02', 6)).toBe('2026-12-05')
    expect(nextWeekday('2026-12-05', 6)).toBe('2026-12-05')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('answers When are you coming? from today, today included unless System → Bookings says later (#858)', () => {
    // Wednesday 2 December 2026
    expect(arrivalFor('this-weekend', '2026-12-02')).toBe('2026-12-05')
    expect(arrivalFor('next-weekend', '2026-12-02')).toBe('2026-12-12')
    expect(arrivalFor('midweek', '2026-12-02')).toBe('2026-12-08')
    // On a Saturday, this weekend is that Saturday; with a day's notice set, the next one
    expect(arrivalFor('this-weekend', '2026-12-05')).toBe('2026-12-05')
    expect(arrivalFor('this-weekend', '2026-12-05', '2026-12-06')).toBe('2026-12-12')
    // On a Monday, midweek is tomorrow
    expect(arrivalFor('midweek', '2026-12-07')).toBe('2026-12-08')
  })

  it('reads the stay as from and to', () => {
    expect(stayRange('2026-12-05', 1)).toBe('Sat 5 to Sun 6 Dec')
    expect(stayRange('2026-12-04', 2)).toBe('Fri 4 to Sun 6 Dec')
    expect(stayRange('2026-12-30', 3)).toBe('Wed 30 Dec to Sat 2 Jan')
  })
})

describe('the first day people can book from (#858)', () => {
  it('this weekend is the Saturday itself when today is a Saturday and bookings start today', () => {
    expect(arrivalFor('this-weekend', '2026-12-26', '2026-12-26')).toBe('2026-12-26')
    expect(arrivalFor('next-weekend', '2026-12-26', '2026-12-26')).toBe('2027-01-02')
  })
  it('starts from today where no earliest day is given, the business default', () => {
    expect(arrivalFor('this-weekend', '2026-12-26')).toBe('2026-12-26')
    expect(arrivalFor('midweek', '2026-12-25', '2026-12-25')).toBe('2026-12-29')
  })
})
