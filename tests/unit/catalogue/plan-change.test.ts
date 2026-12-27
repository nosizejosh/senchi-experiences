/** Reading a change to the plan from words (#111) */
import { describe, expect, it } from 'vitest'
import { parseAddStops, parsePlanChange, parseStayWish, parseStopChange, parseWho } from '../../../layers/catalogue/shared/utils/planChange'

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

describe('who is coming, children and a cot among them (#957)', () => {
  it('reads adults, children and a cot, in digits and words', () => {
    expect(parsePlanChange('2 adults and 2 children on Sunday', TODAY)).toEqual({ adults: 2, children: 2, date: '2026-12-06' })
    expect(parseWho('four of us, two little kids and we need a cot')).toEqual({ guests: 4, children: 2, cot: true })
    expect(parseWho('we\'re two adults with a baby')).toEqual({ adults: 2, cot: true })
    expect(parseWho('one adult and a child')).toEqual({ adults: 1, children: 1 })
    expect(parseWho('no kids after all, and we don\'t need a cot')).toEqual({ children: 0, cot: false })
  })
  it('never counts "for 8 kids" as eight people and eight children too', () => {
    expect(parseWho('for 8 kids')).toEqual({ children: 8 })
    expect(parseWho('make it 3 young children')).toEqual({ children: 3 })
  })
  it('a party for a child, a child-friendly place or a baby shower says nothing of who comes', () => {
    for (const w of ['a kids party for 12', 'a child-friendly day', 'my child\'s birthday', 'a baby shower', 'our baby\'s naming ceremony', 'a kid\'s birthday']) {
      const { children, cot } = parseWho(w)
      expect({ children, cot }, w).toEqual({ children: undefined, cot: undefined })
    }
    expect(parseWho('a kids party for 12').guests).toBe(12)
  })
})

describe('what guests say about children, from the fresh review of #957', () => {
  it('"and" adds the children; a comma says some of them are', () => {
    expect(parseWho('two of us and a child')).toEqual({ guests: 3, children: 1 })
    expect(parseWho('for 3 people plus 2 kids')).toEqual({ guests: 5, children: 2 })
    expect(parseWho('four of us, two kids')).toEqual({ guests: 4, children: 2 })
    expect(parseWho('a family of 5 with 2 kids')).toEqual({ guests: 5, children: 2 })
  })
  it('me and my kids are one adult; my wife and me are not', () => {
    expect(parseWho('how about 2 adults and 2 kids')).toEqual({ adults: 2, children: 2 })
    expect(parseWho('just me and my 2 kids')).toEqual({ adults: 1, children: 2 })
    expect(parseWho('my wife and me and 2 kids')).toEqual({ children: 2 })
    expect(parseWho('2 adults and 2 toddlers')).toEqual({ adults: 2, children: 2 })
  })
  it('another child is one more, and one not coming is none', () => {
    expect(parseWho('add a child')).toEqual({ moreChildren: 1 })
    expect(parseWho('2 more kids')).toEqual({ moreChildren: 2 })
    expect(parseWho('another child')).toEqual({ moreChildren: 1 })
    for (const w of ['the 2 kids are not coming', 'remove the 2 children', 'we\'re not bringing a child', 'we don\'t have kids']) expect(parseWho(w), w).toEqual({ children: 0 })
    expect(parseWho('we don\'t have a baby')).toEqual({ cot: false })
  })
  it('a thing for a child, or a question about one, is nobody', () => {
    for (const w of ['we need a child seat', 'a baby seat please', 'an adult-only stay', 'a baby-friendly place', 'one child is allergic to nuts', 'do you have a cot?', 'is the boat safe for a child?', 'my baby\'s outdooring']) expect(parseWho(w), w).toEqual({})
  })
  it('"no kids" takes no stop away', () => {
    const stops = [{ product: 'lunch', label: 'Riverside lunch' }]
    expect(parseStopChange('lunch at 3pm for 2 adults, no kids', stops)).toEqual({ move: 'lunch', at: '15:00' })
    expect(parseStopChange('no lunch, no kids', stops)).toEqual({ remove: 'lunch' })
    expect(parseAddStops('add a cruise, no kids', [{ slug: 'cruise', name: 'Island cruise', kind: 'experience' }])).toEqual(['cruise'])
  })
})

it('a number word never names a stop: "three of us" isn\'t the Family room for three (#993)', () => {
  const rooms = [{ slug: 'room', name: 'Family room for three', kind: 'stay_night' }, { slug: 'chalet', name: 'Hilltop chalet for four', kind: 'stay_night' }]
  for (const w of ['three of us', 'there are four of us', 'three kids']) expect(parseAddStops(w, rooms), w).toEqual([])
  expect(parseAddStops('the chalet for four of us', rooms)).toEqual(['chalet'])
  expect(parseStopChange('move lunch to three pm', [{ product: 'room', label: 'Family room for three' }, { product: 'lunch', label: 'Riverside lunch' }])).toEqual({ move: 'lunch', at: '15:00' })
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
