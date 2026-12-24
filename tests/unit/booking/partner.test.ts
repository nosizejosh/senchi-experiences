import { describe, expect, it } from 'vitest'
import { partnerDeadline, staysInstant } from '../../../layers/booking/shared/utils/partner'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { answerWindowWords, hourWords, PARTNER_ANSWER_DEFAULTS, PARTNER_ANSWER_RULES, PARTNER_HOURS_MAX, PARTNER_HOURS_MIN, partnerWindow } from '../../../layers/booking/shared/utils/partnerAnswerRules'

const at = (s: string) => new Date(`${s}Z`)
const iso = (d: Date) => d.toISOString().slice(0, 16)

describe('when a partner must answer (D8, D80)', () => {
  it('gives 4 hours in the day', () => {
    expect(iso(partnerDeadline(at('2027-01-11T07:00:00')))).toBe('2027-01-11T11:00')
    expect(iso(partnerDeadline(at('2027-01-11T09:30:00')))).toBe('2027-01-11T13:30')
    expect(iso(partnerDeadline(at('2027-01-11T16:00:00')))).toBe('2027-01-11T20:00')
  })

  it('moves to 10:00 next morning when 4 hours would run past 20:00', () => {
    expect(iso(partnerDeadline(at('2027-01-11T16:01:00')))).toBe('2027-01-12T10:00')
    expect(iso(partnerDeadline(at('2027-01-11T19:59:00')))).toBe('2027-01-12T10:00')
  })

  it('an ask at night is due at 10:00: the same morning before 07:00, the next one after 20:00', () => {
    expect(iso(partnerDeadline(at('2027-01-11T20:00:00')))).toBe('2027-01-12T10:00')
    expect(iso(partnerDeadline(at('2027-01-11T23:45:00')))).toBe('2027-01-12T10:00')
    expect(iso(partnerDeadline(at('2027-01-12T02:00:00')))).toBe('2027-01-12T10:00')
    expect(iso(partnerDeadline(at('2027-01-12T06:59:00')))).toBe('2027-01-12T10:00')
  })

  it('crosses month and year ends', () => {
    expect(iso(partnerDeadline(at('2027-12-31T21:00:00')))).toBe('2028-01-01T10:00')
  })
})

describe('the daily instant allotment (D8, D80)', () => {
  it('sells instantly up to the allotment, then asks', () => {
    expect(staysInstant({ allotment: 10, soldInstantToday: 6, quantity: 4, priceBasis: 'per_person' })).toBe(true)
    expect(staysInstant({ allotment: 10, soldInstantToday: 7, quantity: 4, priceBasis: 'per_person' })).toBe(false)
  })

  it('0 means no daily limit, and stays never use it', () => {
    expect(staysInstant({ allotment: 0, soldInstantToday: 500, quantity: 9, priceBasis: 'group' })).toBe(true)
    expect(staysInstant({ allotment: 1, soldInstantToday: 1, quantity: 1, priceBasis: 'night' })).toBe(true)
  })
})

describe('a host\'s own answer window (#658, D271)', () => {
  const w = { openHour: 6, closeHour: 22, answerHours: 2, nextMorningHour: 8 }
  it('the default is D8\'s, and gives what it always gave', () => {
    expect(PARTNER_ANSWER_DEFAULTS).toEqual({ openHour: 7, closeHour: 20, answerHours: 4, nextMorningHour: 10 })
    expect(iso(partnerDeadline(at('2027-01-11T09:30:00'), PARTNER_ANSWER_DEFAULTS))).toBe('2027-01-11T13:30')
  })
  it('2 hours from 06:00 to 22:00, else by 08:00', () => {
    expect(iso(partnerDeadline(at('2027-01-11T05:59:00'), w))).toBe('2027-01-11T08:00')
    expect(iso(partnerDeadline(at('2027-01-11T06:00:00'), w))).toBe('2027-01-11T08:00')
    expect(iso(partnerDeadline(at('2027-01-11T09:30:00'), w))).toBe('2027-01-11T11:30')
    expect(iso(partnerDeadline(at('2027-01-11T20:00:00'), w))).toBe('2027-01-11T22:00')
    expect(iso(partnerDeadline(at('2027-01-11T20:01:00'), w))).toBe('2027-01-12T08:00')
    expect(iso(partnerDeadline(at('2027-01-11T23:30:00'), w))).toBe('2027-01-12T08:00')
  })
  it('keeps each number in its bounds, and the window must hold together', () => {
    expect(checkRules(PARTNER_ANSWER_RULES, PARTNER_ANSWER_DEFAULTS)).toEqual({ settings: PARTNER_ANSWER_DEFAULTS })
    expect(checkRules(PARTNER_ANSWER_RULES, { ...PARTNER_ANSWER_DEFAULTS, openHour: 4 })).toEqual({ error: 'Partners answer from: a whole number from 05:00 to 12:00.' })
    expect(checkRules(PARTNER_ANSWER_RULES, { ...PARTNER_ANSWER_DEFAULTS, closeHour: 24 })).toHaveProperty('error')
    expect(checkRules(PARTNER_ANSWER_RULES, { ...PARTNER_ANSWER_DEFAULTS, answerHours: 13 })).toHaveProperty('error')
    expect(checkRules(PARTNER_ANSWER_RULES, { ...PARTNER_ANSWER_DEFAULTS, openHour: 10, nextMorningHour: 10 })).toEqual({ error: 'The next morning\'s answer must come after partners start answering.' })
    expect(checkRules(PARTNER_ANSWER_RULES, { openHour: 12, closeHour: 16, answerHours: 5, nextMorningHour: 14 })).toEqual({ error: 'The time to answer must fit between the opening and closing hours.' })
    expect(PARTNER_ANSWER_RULES.hostOwned).toBe(true)
  })
  it('in words', () => {
    expect(answerWindowWords(PARTNER_ANSWER_DEFAULTS)).toBe('within 4 hours between 7am and 8pm, otherwise by 10am the next day')
    expect(answerWindowWords({ openHour: 6, closeHour: 12, answerHours: 1, nextMorningHour: 8 })).toBe('within 1 hour between 6am and 12pm, otherwise by 8am the next day')
    expect(hourWords(23)).toBe('11pm')
  })
})

describe('one partner\'s own hours (#677, D280)', () => {
  const host = { openHour: 6, closeHour: 21, answerHours: 3, nextMorningHour: 9 }
  it('replace the host\'s hours and nothing else; none follows the host', () => {
    expect(partnerWindow(host, null)).toEqual(host)
    expect(partnerWindow(host, 8)).toEqual({ openHour: 6, closeHour: 21, answerHours: 8, nextMorningHour: 9 })
  })
  it('still never ask for an answer at night: past closing waits for the host\'s next morning', () => {
    expect(iso(partnerDeadline(at('2027-01-11T10:00:00'), partnerWindow(host, 8)))).toBe('2027-01-11T18:00')
    expect(iso(partnerDeadline(at('2027-01-11T13:00:00'), partnerWindow(host, 8)))).toBe('2027-01-11T21:00')
    expect(iso(partnerDeadline(at('2027-01-11T13:01:00'), partnerWindow(host, 8)))).toBe('2027-01-12T09:00')
    // Longer than the host's whole day: always the next morning
    expect(iso(partnerDeadline(at('2027-01-11T12:00:00'), partnerWindow({ openHour: 12, closeHour: 16, answerHours: 4, nextMorningHour: 14 }, 12)))).toBe('2027-01-12T14:00')
  })
  it('stay inside the rule\'s own bounds', () => {
    expect([PARTNER_HOURS_MIN, PARTNER_HOURS_MAX]).toEqual([1, 12])
  })
})
