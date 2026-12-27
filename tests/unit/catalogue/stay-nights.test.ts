import { describe, expect, it } from 'vitest'
import { cheapestOf, movedOn, nightRun, quickAnswers, rangeWords, tapDay, weekendsAhead, type NightOffer } from '../../../layers/catalogue/shared/utils/stayNights'
import { childrenIn, littleOnes, whoAfter, whoFrom, whoOnPlan, whoQuery, whoWishes, whoWords, wishesQuery, wishesWithWho } from '../../../layers/catalogue/shared/utils/stayWho'
import { parseStayWords } from '../../../layers/catalogue/shared/utils/stayWords'

/* When and who (#827, D352, D353). 25 December 2026 is a Friday */
const base = { earliest: '2026-12-25', latest: '2028-06-25', weekend: [5, 6], midweek: [2, 3] }
const quick = (o: Partial<typeof base> = {}) => Object.fromEntries(quickAnswers({ ...base, ...o }).map(a => [a.key, a.options.map(r => `${r.date}:${r.nights}`)]))

describe('who is coming once more is said (#957, D408)', () => {
  const two = { guests: 2, children: 0, cot: false }
  const four = { guests: 4, children: 2, cot: false }
  it('counts everyone', () => {
    expect(whoAfter(two, { adults: 2, children: 2 })).toEqual({ guests: 4, children: 2, cot: false })
    expect(whoAfter(two, { guests: 4, children: 2 }), 'four of us, two of them children').toEqual({ guests: 4, children: 2, cot: false })
    expect(whoAfter(two, { guests: 2, children: 2 }), 'two of us and two children').toEqual({ guests: 4, children: 2, cot: false })
    expect(whoAfter(two, { guests: 6, adults: 4 }), 'six people, four adults').toEqual({ guests: 6, children: 0, cot: false })
  })
  it('children alone join the adults, and are put right by saying it again', () => {
    expect(whoAfter(two, { children: 2 })).toEqual({ guests: 4, children: 2, cot: false })
    expect(whoAfter(four, { children: 3 })).toEqual({ guests: 5, children: 3, cot: false })
    expect(whoAfter(four, { children: 0 })).toEqual({ guests: 2, children: 0, cot: false })
  })
  it('another child is on top of those coming', () => {
    expect(whoAfter(four, { moreChildren: 1 })).toEqual({ guests: 5, children: 3, cot: false })
    expect(whoAfter(two, { moreChildren: 1 })).toEqual({ guests: 3, children: 1, cot: false })
  })
  it('a new number of people keeps the children, with a grown-up left', () => {
    expect(whoAfter(four, { guests: 6 })).toEqual({ guests: 6, children: 2, cot: false })
    expect(whoAfter(four, { adults: 3 })).toEqual({ guests: 5, children: 2, cot: false })
    expect(whoAfter(four, { guests: 2 })).toEqual({ guests: 2, children: 1, cot: false })
    expect(whoAfter(four, { cot: true }), 'a baby takes no bed').toEqual({ guests: 4, children: 2, cot: true })
  })
  it('on the plan they are the wishes the host reads, said once', () => {
    const cake = { at: '12:00', text: 'A cake' }
    const once = wishesWithWho([cake], { children: 2, cot: true })
    expect(once.map(w => w.text)).toEqual(['Travelling with 2 children', 'A cot, please', 'A cake'])
    expect(wishesWithWho(once, { children: 1, cot: false }).map(w => w.text)).toEqual(['Travelling with 1 child', 'A cake'])
    expect(wishesWithWho(once, { children: 0, cot: false })).toEqual([cake])
    expect(whoOnPlan(4, once.map(w => w.text))).toEqual({ guests: 4, children: 2, cot: true })
    expect(whoOnPlan(2, ['A cot, please']), 'a baby is in nobody\'s count').toEqual({ guests: 2, children: 0, cot: true })
  })
})

describe('children and a stay for adults only (#866, D375)', () => {
  it('a tap on its calendar says so, with no nearest free night to send them to', () => {
    const nights = new Map<string, NightOffer>([['2027-01-07', { date: '2027-01-07', free: false, pricePesewas: null, why: 'adults', minNights: 1 }], ['2027-01-08', { date: '2027-01-08', free: true, pricePesewas: 70400, minNights: 1 }]])
    const now = { arrive: '2027-01-08', leave: '2027-01-09' }
    expect(tapDay(now, '2027-01-07', nights, true)).toEqual({ picking: now, note: 'It\'s for adults only.' })
    expect(tapDay(now, '2027-01-07', nights)).toEqual({ picking: now, note: 'Every stay here is for adults only.' })
  })
  it('a plan\'s address carries them to the app on an iPhone, for any size of group (#980)', () => {
    const back = (q: string) => whoWishes(whoFrom(Object.fromEntries(new URLSearchParams(q)), 99))
    for (const w of [{ children: 3, cot: true }, { children: 1, cot: false }, { children: 0, cot: true }]) expect(back(`guests=14${wishesQuery([...whoWishes(w), 'A cake'])}`)).toEqual(whoWishes(w))
    expect(wishesQuery(['A cake'])).toBe('')
  })
  it('the number of children is read back from the wishes the host gets, and goes with them', () => {
    expect(childrenIn(whoWishes({ children: 2, cot: true }))).toBe(2)
    expect(childrenIn(whoWishes({ children: 1, cot: false }))).toBe(1)
    // A cot with no children said is for a baby: a stay for adults only doesn't take one either
    expect(childrenIn(['A cot, please'])).toBe(1)
    expect(littleOnes({ children: 0, cot: true })).toBe(1)
    expect(littleOnes({ children: 3, cot: true })).toBe(3)
    expect(littleOnes({ children: 0, cot: false })).toBe(0)
    expect(childrenIn(['Travelling with 3 children who love boats'])).toBe(0)
    expect(childrenIn([])).toBe(0)
  })
})

describe('nights whose first day has gone (#863)', () => {
  it('keep their number from the first day there is, and say so', () => {
    expect(movedOn({ date: '2027-01-01', nights: 3 }, '2027-01-02')).toEqual({ range: { date: '2027-01-02', nights: 3 }, note: 'Fri 1 can\'t be booked any more, so your nights now start on Sat 2.' })
    expect(movedOn({ date: '2027-01-02', nights: 3 }, '2027-01-02')).toBeNull()
  })
})

describe('nightRun', () => {
  it('is the longest run of nights in a row, across the week\'s end too', () => {
    expect(nightRun([5, 6])).toEqual({ start: 5, nights: 2 })
    expect(nightRun([0, 5, 6])).toEqual({ start: 5, nights: 3 })
    expect(nightRun([2, 5, 6])).toEqual({ start: 5, nights: 2 })
    expect(nightRun([6])).toEqual({ start: 6, nights: 1 })
    expect(nightRun([])).toEqual({ start: 5, nights: 2 })
  })
})

describe('quickAnswers', () => {
  it('offers the whole weekend or its last night, and a midweek escape', () => {
    expect(quick()).toEqual({ 'this-weekend': ['2026-12-25:2', '2026-12-26:1'], 'next-weekend': ['2027-01-01:2', '2027-01-02:1'], 'midweek': ['2026-12-29:2'] })
  })
  it('on the Saturday, this weekend is the night left and next weekend is whole', () => {
    expect(quick({ earliest: '2026-12-26' })).toMatchObject({ 'this-weekend': ['2026-12-26:1'], 'next-weekend': ['2027-01-01:2', '2027-01-02:1'] })
  })
  it('on the Sunday, this weekend is the one coming', () => {
    expect(quick({ earliest: '2026-12-27' })).toMatchObject({ 'this-weekend': ['2027-01-01:2', '2027-01-02:1'], 'next-weekend': ['2027-01-08:2', '2027-01-09:1'] })
  })
  it('follows the setting: Thursday to Saturday, and Saturday alone (D353)', () => {
    expect(quick({ earliest: '2026-12-28', weekend: [4, 5, 6] })['this-weekend']).toEqual(['2026-12-31:3', '2027-01-02:1'])
    expect(quick({ earliest: '2026-12-28', weekend: [6] })['this-weekend']).toEqual(['2027-01-02:1'])
  })
  it('leaves out what is past the last day people can book', () => {
    expect(quick({ latest: '2026-12-29' })).toEqual({ 'this-weekend': ['2026-12-25:2', '2026-12-26:1'], 'midweek': ['2026-12-29:2'] })
  })
})

describe('Cheapest weekend', () => {
  it('compares whole weekends only', () => {
    expect(weekendsAhead({ ...base, weeks: 3 }).map(r => r.date)).toEqual(['2026-12-25', '2027-01-01', '2027-01-08'])
    expect(weekendsAhead({ ...base, earliest: '2026-12-26', weeks: 2 }).map(r => r.date)).toEqual(['2027-01-01', '2027-01-08'])
  })
  const w = (...p: Array<number | null>) => p.map((pricePesewas, i) => ({ date: `2027-01-0${i + 1}`, nights: 2, pricePesewas }))
  it('is the soonest of the lowest, and nothing when they all cost the same', () => {
    expect(cheapestOf(w(300, 200, 200))?.date).toBe('2027-01-02')
    expect(cheapestOf(w(200, 200, 200))).toBeNull()
    expect(cheapestOf(w(null, 200, null))).toBeNull()
    expect(cheapestOf(w(null, 200, 100))?.date).toBe('2027-01-03')
  })
})

describe('words', () => {
  it('says the range, and who', () => {
    expect(rangeWords({ date: '2026-12-25', nights: 2 })).toBe('Fri 25 → Sun 27 Dec')
    expect(rangeWords({ date: '2026-12-30', nights: 3 }, 'to')).toBe('Wed 30 Dec to Sat 2 Jan')
    expect(whoWords({ adults: 1, children: 0, cot: false })).toBe('1 guest')
    expect(whoWords({ adults: 2, children: 1, cot: false })).toBe('2 adults, 1 child')
    expect(whoWords({ adults: 2, children: 0, cot: true })).toBe('2 adults and a cot')
    expect(whoWords({ adults: 2, children: 2, cot: true })).toBe('2 adults, 2 children and a cot')
  })
  it('gives the host the children and the cot', () => {
    expect(whoWishes({ children: 0, cot: false })).toEqual([])
    expect(whoWishes({ children: 1, cot: true })).toEqual(['Travelling with 1 child', 'A cot, please'])
  })
  it('keeps who in the address', () => {
    expect(whoFrom({ guests: '4', children: '2', cot: '1' })).toEqual({ adults: 2, children: 2, cot: true })
    expect(whoQuery({ adults: 2, children: 2, cot: true })).toEqual({ guests: '4', children: '2', cot: '1' })
    // Never no adults, and nonsense falls back
    expect(whoFrom({ guests: '2', children: '2' })).toEqual({ adults: 2, children: 0, cot: false })
    expect(whoFrom({ guests: '99', children: 'x' })).toEqual({ adults: 2, children: 0, cot: false })
  })
})

describe('tapDay', () => {
  const nights = new Map<string, NightOffer>()
  for (let d = 1; d <= 31; d++) {
    const date = `2027-03-${String(d).padStart(2, '0')}`
    nights.set(date, { date, free: true, pricePesewas: 70400, minNights: 1 })
  }
  nights.set('2027-03-23', { date: '2027-03-23', free: false, pricePesewas: null, why: 'taken', minNights: 1 })
  nights.set('2027-03-30', { date: '2027-03-30', free: false, pricePesewas: null, why: 'closed', minNights: 1 })
  nights.set('2027-03-26', { date: '2027-03-26', free: true, pricePesewas: 111500, minNights: 2, peakMin: 'Easter', peak: 'Easter' })
  const done = { arrive: '2027-03-10', leave: '2027-03-12' }

  it('two taps: arrive, then leave; a third starts again', () => {
    const a = tapDay(done, '2027-03-15', nights)
    expect(a).toEqual({ picking: { arrive: '2027-03-15', leave: null }, note: null })
    const b = tapDay(a.picking, '2027-03-18', nights)
    expect(b).toEqual({ picking: { arrive: '2027-03-15', leave: '2027-03-18' }, note: null })
    expect(tapDay(b.picking, '2027-03-20', nights).picking).toEqual({ arrive: '2027-03-20', leave: null })
  })
  it('an earlier day than the one you arrive becomes the new arrival', () => {
    expect(tapDay({ arrive: '2027-03-15', leave: null }, '2027-03-11', nights).picking).toEqual({ arrive: '2027-03-11', leave: null })
  })
  it('a taken night says so, names the nearest free ones and changes nothing', () => {
    expect(tapDay(done, '2027-03-23', nights)).toEqual({ picking: done, note: 'Tue 23 is taken. The nearest free nights are Mon 22 and Wed 24.' })
    expect(tapDay(done, '2027-03-30', nights).note).toBe('Tue 30 isn\'t open. The nearest free nights are Mon 29 and Wed 31.')
  })
  it('you can leave on a taken night, but not stay through it', () => {
    const from = { arrive: '2027-03-21', leave: null }
    expect(tapDay(from, '2027-03-23', nights).picking.leave).toBe('2027-03-23')
    expect(tapDay(from, '2027-03-24', nights)).toEqual({ picking: from, note: 'Tue 23 is taken. Leave by then, or arrive after it.' })
  })
  it('says the fewest nights at once, and holds to them', () => {
    const a = tapDay(done, '2027-03-26', nights)
    expect(a.note).toBe('At least 2 nights over Easter.')
    expect(tapDay(a.picking, '2027-03-27', nights)).toEqual({ picking: a.picking, note: 'At least 2 nights over Easter.' })
    expect(tapDay(a.picking, '2027-03-28', nights).picking.leave).toBe('2027-03-28')
  })
  it('up to 14 nights', () => {
    expect(tapDay({ arrive: '2027-03-01', leave: null }, '2027-03-16', nights).note).toBe('I book up to 14 nights at a time.')
  })
})

describe('parseStayWords', () => {
  const say = (t: string) => parseStayWords(t, { ...base, today: '2026-12-25' })
  it('reads the issue\'s own example: on a Friday, "Friday" is the next one', () => {
    expect(say('two nights from Friday for four of us')).toEqual({ date: '2027-01-01', nights: 2, adults: 4 })
  })
  it('reads the quick answers by name', () => {
    expect(say('this weekend')).toEqual({ date: '2026-12-25', nights: 2 })
    expect(say('next weekend for six of us')).toEqual({ date: '2027-01-01', nights: 2, adults: 6 })
    expect(say('a midweek break, one night')).toEqual({ date: '2026-12-29', nights: 1 })
  })
  it('reads adults, children and a cot', () => {
    expect(say('2 adults and 2 children this weekend')).toEqual({ date: '2026-12-25', nights: 2, adults: 2, children: 2 })
    expect(say('four of us, two kids, and we need a cot')).toEqual({ adults: 2, children: 2, cot: true })
    expect(say('13 March, 3 nights')).toEqual({ date: '2027-03-13', nights: 3 })
  })
  it('keeps inside what can be asked for, and says nothing for nothing', () => {
    expect(say('30 nights')).toEqual({ nights: 14 })
    expect(say('somewhere quiet')).toBeNull()
  })
  it('gives the people as said: the sheet says when they are too many', () => {
    expect(say('10 adults and 3 kids')).toEqual({ adults: 10, children: 3 })
    expect(say('a week for 40 people')).toEqual({ nights: 7, adults: 40 })
  })
  it('reads a first and a last day', () => {
    expect(say('Friday to Monday')).toEqual({ date: '2027-01-01', nights: 3 })
    expect(say('sunday to thursday')).toEqual({ date: '2026-12-27', nights: 4 })
    expect(say('26 to 28 March')).toEqual({ date: '2027-03-26', nights: 2 })
    expect(say('Fri 26 → Sun 28 Mar')).toEqual({ date: '2027-03-26', nights: 2 })
    expect(say('26th-28th of march for 3 people')).toEqual({ date: '2027-03-26', nights: 2, adults: 3 })
    expect(say('31 Dec to 2 Jan')).toEqual({ date: '2026-12-31', nights: 2 })
    expect(say('March 26 to March 28')).toEqual({ date: '2027-03-26', nights: 2 })
    expect(say('26 march to 28 march 2028')).toEqual({ date: '2028-03-26', nights: 2 })
  })
  it('reads short names and years', () => {
    expect(say('31 dec')).toEqual({ date: '2026-12-31' })
    expect(say('sat for 2 nights')).toEqual({ date: '2026-12-26', nights: 2 })
    expect(say('25 march 2028')).toEqual({ date: '2028-03-25' })
  })
  it('a weekend further off is not this weekend', () => {
    expect(say('a weekend in March')).toEqual({ date: '2027-03-05', nights: 2 })
    expect(say('first weekend of February')).toEqual({ date: '2027-02-05', nights: 2 })
    expect(say('last weekend in may')).toEqual({ date: '2027-05-28', nights: 2 })
    expect(say('the weekend after next')).toEqual({ date: '2027-01-08', nights: 2 })
    expect(say('the cheapest weekend')).toEqual({ cheapest: true })
    expect(say('weekend')).toEqual({ date: '2026-12-25', nights: 2 })
  })
  it('hears no', () => {
    expect(say('no cot')).toEqual({ cot: false })
    expect(say('two adults, without the baby')).toEqual({ adults: 2, cot: false })
    expect(say('we don\'t need a cot')).toEqual({ cot: false })
    expect(say('no kids')).toEqual({ children: 0 })
  })
  it('a day it can\'t book is not caught, never swapped for another', () => {
    expect(say('25 march 2030')).toBeNull()
    expect(say('1 june 2020 for two people')).toBeNull()
  })
})
