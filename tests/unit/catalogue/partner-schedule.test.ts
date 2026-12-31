import { describe, expect, it } from 'vitest'
import { CLOSE_DATES_MAX, datesBetween, nextRules, scheduleWords, type PartnerRuleNow } from '../../../layers/catalogue/shared/utils/partnerSchedule'

/** A partner's own days, start times and closed dates (#745, D325) */
const today = '2027-01-10'
const weekends: PartnerRuleNow = { id: 'a', daysOfWeek: [0, 6], startTimes: ['10:00'], capacityPerSlot: 12, validFrom: '2026-12-01', validTo: '2027-06-30', minNights: null }
const wednesdays: PartnerRuleNow = { id: 'b', daysOfWeek: [3], startTimes: [], capacityPerSlot: 4, validFrom: '2026-12-01', validTo: null, minNights: null }
const ok = (r: ReturnType<typeof nextRules>) => 'rules' in r ? r.rules : r.error

describe('the days as they would be', () => {
  it('a set keeps its places and dates; its days and times are the partner\'s, tidied', () => {
    expect(ok(nextRules([weekends], [{ id: 'a', days: [6, 5, 6], times: ['14:00', '09:00', '14:00'] }], today)))
      .toEqual([{ ...weekends, daysOfWeek: [5, 6], startTimes: ['09:00', '14:00'] }])
  })

  it('a new set takes the first\'s places and starts today', () => {
    expect(ok(nextRules([weekends], [{ id: 'a', days: [0, 6], times: ['10:00'] }, { id: null, days: [3], times: ['16:00'] }], today))[1])
      .toEqual({ id: null, daysOfWeek: [3], startTimes: ['16:00'], capacityPerSlot: 12, validFrom: today, validTo: null, minNights: null })
  })

  it.each([
    ['no days at all: that would leave it with no schedule', [weekends], [], /Keep at least one day/],
    ['a set with no day', [weekends], [{ id: 'a', days: [], times: ['10:00'] }], /at least one day in each set/],
    ['times taken away', [weekends], [{ id: 'a', days: [6], times: [] }], /start time/],
    ['a new set with no time', [wednesdays], [{ id: 'b', days: [3], times: [] }, { id: null, days: [5], times: [] }], /start time/],
    ['a set that has gone', [weekends], [{ id: 'z', days: [6], times: ['10:00'] }], /host changed/],
    ['a day in two sets', [weekends, wednesdays], [{ id: 'a', days: [6, 3], times: ['10:00'] }, { id: 'b', days: [3], times: [] }], /Wednesday is in two sets/],
    ['the first days ever, which say how many it takes', [], [{ id: null, days: [6], times: ['10:00'] }], /Ask your host/]
  ])('refuses %s', (_label, now, sent, words) => {
    expect(ok(nextRules(now, sent, today))).toMatch(words)
  })

  it('one sold any time of day stays that way', () => {
    expect(ok(nextRules([wednesdays], [{ id: 'b', days: [4], times: [] }], today))).toEqual([{ ...wednesdays, daysOfWeek: [4] }])
  })

  it('reads in words for the host', () => {
    expect(scheduleWords([weekends, wednesdays], today)).toBe('Weekends at 10:00, until 2027-06-30; Wednesdays')
    expect(scheduleWords([{ ...wednesdays, validFrom: '2027-02-01' }], today)).toBe('Wednesdays, from 2027-02-01')
  })
})

describe('dates to close', () => {
  it('both ends included, over a month\'s end', () => {
    expect(datesBetween('2027-01-30', '2027-02-01')).toEqual(['2027-01-30', '2027-01-31', '2027-02-01'])
    expect(datesBetween('2027-01-30', '2027-01-30')).toEqual(['2027-01-30'])
  })
  it('none backwards or on a day that isn\'t', () => {
    expect(datesBetween('2027-02-01', '2027-01-30')).toBeNull()
    expect(datesBetween('2027-02-30', '2027-03-02')).toBeNull()
  })
  it('stops one past the most, so a long range is refused without being made', () => {
    expect(datesBetween('2027-01-01', '2037-01-01')).toHaveLength(CLOSE_DATES_MAX + 1)
  })
})
