/** Reading a change to the plan from words (#111) */
import { describe, expect, it } from 'vitest'
import { parsePlanChange } from '../../../layers/catalogue/shared/utils/planChange'

const TODAY = '2026-11-30' // a Monday

describe('parsePlanChange', () => {
  it('reads group sizes in digits and words', () => {
    expect(parsePlanChange('make it 6 people', TODAY)).toEqual({ guests: 6 })
    expect(parsePlanChange("we're eight", TODAY)).toEqual({ guests: 8 })
    expect(parsePlanChange('for 12', TODAY)).toEqual({ guests: 12 })
    expect(parsePlanChange('about twenty of us', TODAY)).toEqual({ guests: 20 })
  })
  it('does not read times or nights as people', () => {
    expect(parsePlanChange('for 2 nights', TODAY).guests).toBeUndefined()
    expect(parsePlanChange('make it 10 am', TODAY).guests).toBeUndefined()
  })
  it('reads days of the week', () => {
    expect(parsePlanChange('this saturday', TODAY).date).toBe('2026-12-05')
    expect(parsePlanChange('saturday', TODAY).date).toBe('2026-12-05')
    expect(parsePlanChange('next saturday', TODAY).date).toBe('2026-12-12')
    expect(parsePlanChange('monday', TODAY).date).toBe('2026-12-07')
    expect(parsePlanChange('tomorrow', TODAY).date).toBe('2026-12-01')
  })
  it('reads dates, rolling past ones into next year', () => {
    expect(parsePlanChange('13 March', TODAY).date).toBe('2027-03-13')
    expect(parsePlanChange('march 13th', TODAY).date).toBe('2027-03-13')
    expect(parsePlanChange('on the 14th', TODAY).date).toBe('2026-12-14')
    expect(parsePlanChange('the 2nd', TODAY).date).toBe('2026-12-02')
    expect(parsePlanChange('31 February', TODAY).date).toBeUndefined()
  })
  it('reads both at once', () => {
    expect(parsePlanChange('make it 6 people on Sunday', TODAY)).toEqual({ guests: 6, date: '2026-12-06' })
  })
  it('leaves anything else alone', () => {
    expect(parsePlanChange('add a cake', TODAY)).toEqual({})
  })
})
