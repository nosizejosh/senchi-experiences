import { describe, expect, it } from 'vitest'
import { PERCENT_RULES, percentLimits, percentProblem, scaleProblem, startScale } from '../../../layers/catalogue/shared/utils/percentRules'

// #1084: the percents agreed with partners
const r = { ...PERCENT_RULES.defaults, commissionLeast: 5, commissionMost: 15, keepsMost: 50 }
const scale = [{ minDaysBefore: 14, partnerKeepsPercent: 0 }, { minDaysBefore: 0, partnerKeepsPercent: 100 }]

describe('percentProblem', () => {
  it('takes a whole percent inside the bounds, its ends too', () => {
    expect([5, 10, 15].map(n => percentProblem('commission', n, r))).toEqual([null, null, null])
    expect(percentProblem('commission', null, r)).toBeNull()
  })
  it('says why not, naming the two whole percents beside a part of one', () => {
    expect(percentProblem('commission', 12.5, r)).toBe('A commission is a whole percent, so 12.5% can\'t be kept. Use 12% or 13%.')
    expect(percentProblem('commission', 16, r)).toBe('A commission is from 5% to 15% (System → Bookings).')
    expect(percentProblem('commission', 0, r)).toBe('A commission is from 5% to 15% (System → Bookings).')
  })
  it('leaves what was agreed before alone', () => {
    expect(percentProblem('commission', 40, r, [40])).toBeNull()
  })
})

describe('what a partner keeps, step by step', () => {
  it('lets a step stay at what that step has, and no other', () => {
    expect(scaleProblem(scale, r, scale)).toBeNull()
    expect(scaleProblem([{ minDaysBefore: 14, partnerKeepsPercent: 100 }, scale[1]!], r, scale)).toBe('What a partner keeps is from 0% to 50% (System → Bookings).')
    expect(scaleProblem(scale, r, null)).toMatch(/from 0% to 50%/)
  })
  it('starts new terms inside the bound, and as they were with none', () => {
    expect(startScale(scale, r).map(t => t.partnerKeepsPercent)).toEqual([0, 50])
    expect(startScale(scale, PERCENT_RULES.defaults)).toEqual(scale)
  })
})

it('stretches a box to what is there already, so opening a page changes nothing', () => {
  expect(percentLimits('commission', r, [40])).toEqual([5, 40])
  expect(percentLimits('commission', r, [null])).toEqual([5, 15])
})
