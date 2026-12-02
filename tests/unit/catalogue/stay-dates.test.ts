import { describe, expect, it } from 'vitest'
import { addDays, arrivalFor, nextWeekday, stayRange } from '../../../layers/catalogue/shared/utils/stayDates'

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
