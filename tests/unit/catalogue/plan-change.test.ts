/** Reading a change to the plan from words (#111) */
import { describe, expect, it } from 'vitest'
import { parsePlanChange, parseStayWish, parseStopChange } from '../../../layers/catalogue/shared/utils/planChange'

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

describe('parseStopChange', () => {
  const stops = [
    { product: 'transfer-accra-return', label: 'Return transfer from Accra' },
    { product: 'dodi-island-cruise', label: 'Island cruise on the Volta' },
    { product: 'afrikiko-riverside-lunch', label: 'Riverside lunch' }
  ]
  it('moves a stop to a time', () => {
    expect(parseStopChange('move lunch to 3pm', stops)).toEqual({ move: 'afrikiko-riverside-lunch', at: '15:00' })
    expect(parseStopChange('lunch at 2:30', stops)).toEqual({ move: 'afrikiko-riverside-lunch', at: '14:30' })
    expect(parseStopChange('cruise at 10', stops)).toEqual({ move: 'dodi-island-cruise', at: '10:00' })
    expect(parseStopChange('can we do the cruise at 9am', stops)).toEqual({ move: 'dodi-island-cruise', at: '09:00' })
  })
  it('reads hours spoken as words (#169)', () => {
    expect(parseStopChange('move lunch to three pm', stops)).toEqual({ move: 'afrikiko-riverside-lunch', at: '15:00' })
    expect(parseStopChange("lunch at two o'clock", stops)).toEqual({ move: 'afrikiko-riverside-lunch', at: '14:00' })
    expect(parseStopChange('cruise at ten am', stops)).toEqual({ move: 'dodi-island-cruise', at: '10:00' })
    expect(parseStopChange('move lunch to 3 p.m.', stops)).toEqual({ move: 'afrikiko-riverside-lunch', at: '15:00' })
  })
  it('removes a stop', () => {
    expect(parseStopChange('skip the cruise', stops)).toEqual({ remove: 'dodi-island-cruise' })
    expect(parseStopChange('no lunch please', stops)).toEqual({ remove: 'afrikiko-riverside-lunch' })
  })
  it('ignores what it does not understand', () => {
    expect(parseStopChange('make it 6 people', stops)).toBeNull()
    expect(parseStopChange('lunch sounds great', stops)).toBeNull()
  })
})

describe('parseStayWish (#207)', () => {
  it('reads a spend and a feel', () => {
    expect(parseStayWish('just me, quiet and on a budget')).toEqual({ spend: 'light', feel: 'quiet' })
    expect(parseStayWish('we want to treat ourselves')).toEqual({ spend: 'treat' })
    expect(parseStayWish('somewhere lively for the team')).toEqual({ feel: 'lively' })
    expect(parseStayWish('mid-range is fine')).toEqual({ spend: 'middle' })
  })
  it('leaves everything else alone', () => {
    expect(parseStayWish('move lunch to 3pm')).toEqual({})
    expect(parseStayWish('6 of us on Sunday')).toEqual({})
  })
})
