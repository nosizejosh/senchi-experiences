/** One rule per weekday for any dates (#178) */
import { describe, expect, it } from 'vitest'
import { clashingRule, describeRule, ruleClashMessage, whenItRuns, type RuleShape } from '../../../layers/catalogue/shared/utils/scheduleRules'

const weekend: RuleShape = { daysOfWeek: [0, 6], startTimes: ['10:00', '14:00'], capacityPerSlot: 20, validFrom: '2026-12-01', validTo: null }

describe('schedule rules', () => {
  it('refuses the same rule twice', () => {
    expect(ruleClashMessage([weekend], { ...weekend })).toBe('That rule is already there (Sat, Sun · 10:00, 14:00 · 20 places).')
  })
  it('refuses a second rule for a day already covered on overlapping dates', () => {
    expect(ruleClashMessage([weekend], { daysOfWeek: [6], startTimes: ['11:00'], capacityPerSlot: 10, validFrom: '2027-01-01', validTo: '2027-03-31' }))
      .toBe("Sat already has a rule for those dates (Sat, Sun · 10:00, 14:00 · 20 places). Remove that one first, or give this one dates that don't overlap.")
  })
  it('allows other days, and the same day in another season', () => {
    expect(clashingRule([weekend], { daysOfWeek: [1, 2, 3], startTimes: ['09:00'], capacityPerSlot: 10, validFrom: '2026-12-01', validTo: null })).toBeNull()
    const summer: RuleShape = { ...weekend, validFrom: '2027-06-01', validTo: '2027-08-31' }
    const winter: RuleShape = { ...weekend, startTimes: ['11:00'], validFrom: '2027-09-01', validTo: null }
    expect(clashingRule([summer], winter)).toBeNull()
  })
  it('describes a rule Monday first', () => {
    expect(describeRule(weekend)).toBe('Sat, Sun · 10:00, 14:00 · 20 places')
  })
  it('says when it runs in plain words for guests (#179)', () => {
    expect(whenItRuns(weekend)).toBe('Weekends at 10:00 and 14:00')
    expect(whenItRuns({ daysOfWeek: [1, 2, 3, 4, 5], startTimes: ['09:00'] })).toBe('Weekdays at 09:00')
    expect(whenItRuns({ daysOfWeek: [5, 1, 3], startTimes: [] })).toBe('Mondays, Wednesdays and Fridays')
    expect(whenItRuns({ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: ['16:00', '07:30'] })).toBe('Every day at 07:30 and 16:00')
  })
})
