/**
 * Booking holds, quotes and how far ahead as settings (#657, D267, D270):
 * the group's bounds and cross check, the words guests and agents read, and
 * the terms version a new hold time makes.
 */
import { describe, expect, it } from 'vitest'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { aheadWords, BOOKING_DEFAULTS, BOOKING_RULES, bookingTermsVersion, bookingWords, DEFAULT_BOOKING_WORDS, earliestBookable, earliestRule, earliestWords, latestBookable, sameDayClosed, tooSoonWords } from '../../../layers/booking/shared/utils/bookingRules'
import { HOST_BOOKING_DEFAULTS, HOST_BOOKING_RULES } from '../../../layers/booking/shared/utils/hostBookingRules'
import { BOOKING_TERMS_VERSION } from '../../../layers/themes/shared/utils/wording'
import { openApiSpec } from '../../../layers/catalogue/shared/utils/apiV1'
import { mcpInstructions, mcpTools } from '../../../layers/booking/server/mcp/tools'
import { todayLists, type TodayBooking } from '../../../layers/booking/shared/utils/staff'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

const D = BOOKING_DEFAULTS

describe('the booking rules (#657)', () => {
  it('default to the numbers the code had', () => {
    expect(D).toEqual({ holdMinutes: 15, holdsPerContact: 3, horizonDays: 548, slotDays: 120, listDays: 90, earliestDays: 0, sameDayUntil: 'none', weekendNights: '5,6', midweekNights: '2,3', cheapestWeeks: 6 })
    expect(HOST_BOOKING_DEFAULTS).toEqual({ quoteAboveGuests: 10, quoteLateHours: 24, balanceAheadDays: 7, groupMoves: 'organiser' })
    expect(BOOKING_RULES.defaults).toBe(D)
  })
  it('keep each number inside the bounds in docs/code/55', () => {
    expect(checkRules(BOOKING_RULES, { ...D, holdMinutes: 9 })).toEqual({ error: 'Places held while the guest pays: a whole number from 10 minutes to 30 minutes.' })
    // Never longer than a checkout link is reused (CHECKOUT_REUSE_MINUTES, a fixed guarantee): no second checkout for held places
    expect(checkRules(BOOKING_RULES, { ...D, holdMinutes: 30 })).toHaveProperty('settings')
    expect(checkRules(BOOKING_RULES, { ...D, holdMinutes: 31 })).toHaveProperty('error')
    expect(checkRules(BOOKING_RULES, { ...D, holdsPerContact: 11 })).toHaveProperty('error')
    expect(checkRules(HOST_BOOKING_RULES, { ...HOST_BOOKING_DEFAULTS, quoteAboveGuests: 1 })).toHaveProperty('error')
    expect(checkRules(BOOKING_RULES, { ...D, horizonDays: 731 })).toHaveProperty('error')
    expect(checkRules(BOOKING_RULES, { ...D, listDays: 13 })).toHaveProperty('error')
    // What a weekend is (#827, D353): from the list, and never on a midweek night
    expect(checkRules(BOOKING_RULES, { ...D, weekendNights: '4,5,6' })).toHaveProperty('settings')
    expect(checkRules(BOOKING_RULES, { ...D, weekendNights: '1,2' })).toHaveProperty('error')
    expect(checkRules(BOOKING_RULES, { ...D, weekendNights: '4,5,6', midweekNights: '3,4' })).toEqual({ error: 'A midweek escape can\'t be on a weekend night.' })
    expect(checkRules(BOOKING_RULES, { ...D, cheapestWeeks: 13 })).toHaveProperty('error')
    expect(checkRules(HOST_BOOKING_RULES, { ...HOST_BOOKING_DEFAULTS, quoteLateHours: 169 })).toHaveProperty('error')
    expect(checkRules(HOST_BOOKING_RULES, { ...HOST_BOOKING_DEFAULTS, balanceAheadDays: 0 })).toHaveProperty('error')
  })
  it('never make departures or list closed dates further ahead than people can book', () => {
    expect(checkRules(BOOKING_RULES, { ...D, horizonDays: 100 })).toEqual({ error: 'Departures can\'t be made further ahead than people can book.' })
    expect(checkRules(BOOKING_RULES, { ...D, horizonDays: 100, slotDays: 100, listDays: 101 })).toEqual({ error: 'An experience page can\'t list closed dates further ahead than people can book.' })
    expect(checkRules(BOOKING_RULES, { ...D, horizonDays: 100, slotDays: 100, listDays: 100 })).toHaveProperty('settings')
  })
})

describe('how far ahead, in words and dates', () => {
  it('says months from two months up, days below, never more than a day over the days', () => {
    expect(aheadWords(548)).toBe('18 months')
    expect(aheadWords(730)).toBe('24 months')
    expect(aheadWords(365)).toBe('12 months')
    expect(aheadWords(59)).toBe('59 days')
    expect(aheadWords(60)).toBe('2 months')
    expect(aheadWords(77)).toBe('2 months')
    expect(aheadWords(90)).toBe('2 months')
    expect(aheadWords(91)).toBe('3 months')
    expect(aheadWords(45)).toBe('45 days')
  })
  it('the last day that can be booked', () => {
    expect(latestBookable({ horizonDays: 548 }, new Date('2027-01-01T10:00:00Z'))).toBe('2028-07-02')
    expect(latestBookable({ horizonDays: 30 }, new Date('2027-01-01T10:00:00Z'))).toBe('2027-01-31')
  })
})

describe('same-day bookings close at an hour (#863, D374)', () => {
  const at = (t: string) => new Date(`2027-01-01T${t}Z`)
  const six = { ...D, sameDayUntil: '18' }
  it('today until the hour, tomorrow from it, today again after midnight', () => {
    expect(earliestBookable(six, at('17:59:59'))).toBe('2027-01-01')
    expect(earliestBookable(six, at('18:00:00'))).toBe('2027-01-02')
    expect(earliestBookable(six, at('23:59:59'))).toBe('2027-01-02')
    expect(earliestBookable(six, new Date('2027-01-02T00:00:00Z'))).toBe('2027-01-02')
  })
  it('no cut-off by default, and none that matters when the first day is already later', () => {
    expect(earliestBookable(D, at('23:59:59'))).toBe('2027-01-01')
    expect(earliestBookable({ ...six, earliestDays: 1 }, at('19:00:00'))).toBe('2027-01-02')
    expect(sameDayClosed({ ...six, earliestDays: 1 }, at('19:00:00'))).toBe(false)
  })
  it('says why, and what the first day is', () => {
    expect(tooSoonWords(six, at('19:00:00'))).toBe('Bookings for today closed at 18:00. The first day now is tomorrow.')
    expect(earliestWords(six, at('19:00:00'))).toBe('tomorrow: same-day bookings closed at 18:00')
    expect(tooSoonWords({ ...D, earliestDays: 1 }, at('19:00:00'))).toBe('Bookings start from tomorrow.')
  })
  it('words that are kept say the rule, not the hour they were made', () => {
    expect(earliestRule(six)).toBe('today (until 18:00, then tomorrow)')
    expect(earliestRule(D)).toBe('today')
    expect(earliestRule({ ...six, earliestDays: 2 })).toBe('2 days from today')
  })
  it('the pages read the same rule from the public words, where none is null and never midnight', () => {
    expect(bookingWords(D).sameDayUntil).toBeNull()
    expect(bookingWords(six).sameDayUntil).toBe(18)
    expect(earliestBookable(bookingWords(six), at('18:00:00'))).toBe('2027-01-02')
    expect(earliestBookable(bookingWords(D), at('18:00:00'))).toBe('2027-01-01')
    // Rules saved before there was a cut-off, and words from a page kept offline, have none
    expect(earliestBookable({ earliestDays: 0 }, at('23:00:00'))).toBe('2027-01-01')
  })
  it('only an hour from the list', () => {
    expect(checkRules(BOOKING_RULES, six)).toHaveProperty('settings')
    expect(checkRules(BOOKING_RULES, { ...D, sameDayUntil: '0' })).toHaveProperty('error')
    expect(checkRules(BOOKING_RULES, { ...D, sameDayUntil: '24' })).toHaveProperty('error')
  })
})

describe('the terms version follows the hold time (#439, D133, #657)', () => {
  it('is the words\' own version at today\'s hold', () => {
    expect(bookingTermsVersion(D)).toBe(BOOKING_TERMS_VERSION)
    expect(DEFAULT_BOOKING_WORDS.termsVersion).toBe(BOOKING_TERMS_VERSION)
  })
  it('is a new version for a new hold, the same for the same one, and fits the routes\' 40 characters', () => {
    const v20 = bookingTermsVersion({ holdMinutes: 20 })
    expect(v20).not.toBe(BOOKING_TERMS_VERSION)
    expect(v20.startsWith(`${BOOKING_TERMS_VERSION}-`)).toBe(true)
    expect(v20).toMatch(/-[0-9a-f]{8}$/)
    expect(bookingTermsVersion({ holdMinutes: 20 })).toBe(v20)
    expect(bookingTermsVersion({ holdMinutes: 30 })).not.toBe(v20)
    expect(v20.length).toBeLessThanOrEqual(40)
  })
  it('the platform\'s partner window is quoted too (#658)', () => {
    const p = { openHour: 7, closeHour: 20, answerHours: 2, nextMorningHour: 10 }
    expect(bookingTermsVersion(D, p)).not.toBe(BOOKING_TERMS_VERSION)
    expect(bookingTermsVersion(D, { ...p, answerHours: 4 })).toBe(BOOKING_TERMS_VERSION)
    expect(bookingWords(D, p).partnerAnswer).toEqual(p)
    expect(bookingTermsVersion({ holdMinutes: 20 }, p)).not.toBe(bookingTermsVersion({ holdMinutes: 20 }))
  })
  it('says the platform\'s group size, a host rule since #674, and it changes no terms', () => {
    expect(DEFAULT_BOOKING_WORDS.quoteAboveGuests).toBe(10)
    const w = bookingWords(D, undefined, undefined, { quoteAboveGuests: 25 })
    expect([w.quoteAboveGuests, w.termsVersion]).toEqual([25, BOOKING_TERMS_VERSION])
  })
  it('numbers the terms don\'t quote don\'t change it', () => {
    expect(bookingWords({ ...D, holdsPerContact: 5, horizonDays: 365 }).termsVersion).toBe(BOOKING_TERMS_VERSION)
  })
})

describe('what agents read says the settings (#657)', () => {
  const w = { holdMinutes: 25, holdsPerContact: 2, quoteAboveGuests: 16, horizonDays: 365, listDays: 60, earliestDays: 0, weekendNights: [5, 6], midweekNights: [2, 3], cheapestWeeks: 6 }
  it('the API description', () => {
    const text = JSON.stringify(openApiSpec('https://x.test', BRAND, w))
    expect(text).toContain('holds its places for 25 minutes')
    expect(text).toContain('more than 16 guests')
    expect(text).toContain('up to 12 months ahead')
    expect(text).toContain('closed dates in the next 60 days')
    expect(text).toContain('already has 2 bookings waiting to be paid')
    expect(text).not.toMatch(/15 minutes|more than 10 guests|18 months|next 90 days|has 3 bookings/)
    expect(JSON.stringify(openApiSpec('https://x.test', BRAND))).toContain('holds its places for 15 minutes')
  })
  it('the MCP instructions and tools', () => {
    expect(mcpInstructions(BRAND, w)).toContain('holds the places for 25 minutes')
    const tools = JSON.stringify(mcpTools(w))
    expect(tools).toContain('holds the places for 25 minutes')
    expect(tools).toContain('at most 2 bookings waiting to be paid')
    expect(tools).toContain('today to 12 months ahead')
    expect(tools).toContain('next 60 days')
    expect(tools).not.toMatch(/15 minutes|at most 3 |18 months|next 90 days/)
  })
})

describe('Today follows the late and coming-due settings (#657)', () => {
  const now = new Date('2027-03-10T09:00:00Z')
  const b = (o: Partial<TodayBooking>) => ({ code: 'SNCH-AAAAAA', status: 'requested', themeName: 'Day out', onDate: '2027-04-01', guests: 2, contactName: 'Ama', totalPesewas: null, leftPesewas: 0, balanceDueDate: null, holdExpiresAt: null, quoteValidUntil: null, createdAt: '2027-03-10T06:00:00Z', lines: [], ...o } as TodayBooking)
  it('a quote request 3 hours old is late after 2 hours, not after 24', () => {
    expect(todayLists([b({})], now, { quoteLateHours: 2, balanceAheadDays: 7 }).quoteRequests[0]!.late).toBe(true)
    expect(todayLists([b({})], now, { quoteLateHours: 24, balanceAheadDays: 7 }).quoteRequests[0]!.late).toBe(false)
  })
  it('a balance due in 10 days shows with 14 days ahead, not 7', () => {
    const due = b({ status: 'confirmed', totalPesewas: 100_000, leftPesewas: 70_000, balanceDueDate: '2027-03-20' })
    expect(todayLists([due], now, { quoteLateHours: 24, balanceAheadDays: 14 }).balances).toHaveLength(1)
    expect(todayLists([due], now, { quoteLateHours: 24, balanceAheadDays: 7 }).balances).toHaveLength(0)
  })
})
