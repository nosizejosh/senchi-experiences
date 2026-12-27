import { describe, expect, it } from 'vitest'
import { amountFrom, cashOn, costOfWinning, costsByMonth, entryProblem, monthsIn, readCsv, spendGaps, COST_LINES, type Entry } from '../../../layers/rules/shared/measures/entries'

/** What the money rules are typed or sent (#1091, D432) */
const TODAY = '2027-03-10'
const entry = (kind: Entry['kind'], day: string, line: string, amountPesewas: number, campaign = ''): Entry => ({ kind, day, line, campaign, amountPesewas })

describe('an amount as typed', () => {
  it('is read to the pesewa, digit by digit', () => {
    expect(['1234.50', '1,234.5', 'GH₵1,234.50', 'GHS 20', '0', '0.07', '1.15', '4.35', '8.29', ' 12 '].map(amountFrom)).toEqual([123450, 123450, 123450, 2000, 0, 7, 115, 435, 829, 1200])
  })
  it('refuses what isn\'t one, rather than guess', () => {
    expect(['', '-5', '1.234', '12,34', '1.234,50', '1e3', 'ten', '5 0', '.5', '1000000000.01', 'NaN'].map(amountFrom)).toEqual(Array.from({ length: 11 }, () => null))
  })
})

describe('what may be entered', () => {
  it('a real day that has come, a line there is, 0 or more', () => {
    expect(entryProblem(entry('cost', '2027-03-01', 'tools', 0), TODAY)).toBeNull()
    expect(entryProblem(entry('spend', TODAY, 'instagram', 5, 'easter-2027'), TODAY)).toBeNull()
    expect(entryProblem(entry('cost', '2027-04-01', 'tools', 1), TODAY)).toBe('That month hasn\'t started')
    expect(entryProblem(entry('cash', '2027-03-11', 'bank', 1), TODAY)).toBe('That day hasn\'t come')
    expect(entryProblem(entry('cash', '2027-02-30', 'bank', 1), TODAY)).toContain('isn\'t a day on the calendar')
    expect(entryProblem(entry('cost', '2027-02-02', 'tools', 1), TODAY)).toBe('A cost is for a whole month')
    expect(entryProblem(entry('cost', '2027-02-01', 'constructor', 1), TODAY)).toContain('isn\'t a line')
    expect(entryProblem(entry('cash', '2027-02-01', 'momo', 1), TODAY)).toContain('isn\'t an account')
    expect(entryProblem(entry('spend', '2027-02-01', 'Insta gram', 1), TODAY)).toContain('isn\'t a channel')
    expect(entryProblem(entry('cash', '2027-02-01', 'bank', -1), TODAY)).toContain('0 or more')
  })
})

describe('a CSV', () => {
  it('reads what it can, and names each line it can\'t with why', () => {
    const csv = '\uFEFFmonth,line,amount\r\n2027-01,Tools,"1,200.50"\r\n2027-13,tools,5\r\n\r\n2027-01,one offs,0\r\n2027-01,rent,5\r\n2027-02,tools,abc\r\n2027-02,tools\r\n2027-01,tools,900\r\n2027-02,"legal,5'
    const { entries, refused } = readCsv('cost', csv, TODAY)
    expect(entries).toEqual([entry('cost', '2027-01-01', 'tools', 120050), entry('cost', '2027-01-01', 'one_offs', 0)])
    expect(refused.map(r => `${r.line}: ${r.why}`)).toEqual([
      '3: "2027-13" isn\'t a month, such as 2027-03', '6: "rent" isn\'t a line: people, scouts, marketing, tools, legal, one_offs', '7: "abc" isn\'t an amount in cedis, such as 1234.50',
      '8: 2 columns, not 3: month, line, amount', '9: The same as line 2: only one amount each', '10: A quote is never closed'
    ])
  })
  it('needs no heading, and takes a wrong one for a row it can\'t read', () => {
    expect(readCsv('spend', '2027-03-05,Instagram,easter,120\n2027-03-05,instagram,,30', TODAY).entries).toEqual([entry('spend', '2027-03-05', 'instagram', 12000, 'easter'), entry('spend', '2027-03-05', 'instagram', 3000)])
    expect(readCsv('cash', 'day,account,amount\n2027-03-05,bank,1', TODAY).refused.map(r => r.line)).toEqual([1])
  })
})

describe('what is missing is never 0', () => {
  const month = (m: string, over: Record<string, number> = {}) => Object.keys(COST_LINES).map(l => entry('cost', `${m}-01`, l, over[l] ?? 0))
  it('a month counts once every line is in', () => {
    const r = costsByMonth([...month('2027-01', { people: 500, tools: 20 }), ...month('2027-02').filter(e => e.line !== 'legal')], ['2027-01', '2027-02', '2027-03'])
    expect([...r.known]).toEqual([['2027-01', 520]])
    expect(r.missing).toEqual([{ month: '2027-02', lines: ['legal'] }, { month: '2027-03', lines: Object.keys(COST_LINES) }])
    expect(monthsIn({ from: '2026-11-15', to: '2027-02-01' })).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  })
  it('a balance counts for so many days, and both accounts are needed', () => {
    const cash = [entry('cash', '2027-03-01', 'bank', 900), entry('cash', '2027-03-04', 'bank', 700), entry('cash', '2027-03-02', 'paystack', 50), entry('cash', '2027-03-09', 'bank', 1)]
    expect(cashOn(cash, '2027-03-08', 7)).toEqual({ pesewas: 750, missing: [] })
    expect(cashOn(cash, '2027-03-09', 7)).toEqual({ pesewas: null, missing: ['paystack'] })
    expect(cashOn([], '2027-03-09', 7)).toEqual({ pesewas: null, missing: ['bank', 'paystack'] })
  })
  it('a channel\'s days are asked for while it runs; 0 says it stopped', () => {
    const spend = [entry('spend', '2027-03-01', 'instagram', 10), entry('spend', '2027-03-03', 'instagram', 5, 'easter'), entry('spend', '2027-03-04', 'instagram', 0), entry('spend', '2027-03-08', 'instagram', 7), entry('spend', '2027-03-02', 'tiktok', 9)]
    expect(spendGaps(spend, 'instagram', { from: '2027-02-20', to: '2027-03-10' })).toEqual(['2027-03-02', '2027-03-09', '2027-03-10'])
    expect(spendGaps(spend, 'instagram', { from: '2027-03-05', to: '2027-03-08' })).toEqual([])
    expect(spendGaps(spend, 'facebook', { from: '2027-03-01', to: '2027-03-10' })).toEqual([])
    // It was running when the dates begin, whatever day it started
    expect(spendGaps(spend, 'tiktok', { from: '2027-03-09', to: '2027-03-10' })).toEqual(['2027-03-09', '2027-03-10'])
  })
})

describe('what a booking cost to win', () => {
  const won = (kind: 'day_out' | 'weekend', campaign: string | null, marginPesewas: number) => ({ kind, campaign, marginPesewas })
  it('a campaign\'s spend goes to its own bookings, the rest to all; together they are the spend', () => {
    // 300 for easter's one booking; 150 with no campaign and 150 for one that won nothing, over all three
    const out = costOfWinning('instagram', [{ campaign: 'easter', amountPesewas: 300 }, { campaign: '', amountPesewas: 150 }, { campaign: 'jan', amountPesewas: 150 }], [won('weekend', 'easter', 1000), won('day_out', null, 400), won('day_out', 'other', 600)])
    expect(out).toEqual([
      { part: 'channel:instagram', unit: 'pesewas', value: 200, top: 600, bottom: 3 },
      { part: 'share:instagram', unit: 'bp', value: 3000, top: 600, bottom: 2000 },
      { part: 'day_out:instagram', unit: 'pesewas', value: 100, top: 200, bottom: 2 },
      { part: 'weekend:instagram', unit: 'pesewas', value: 400, top: 400, bottom: 1 }
    ])
  })
  it('spend that won nothing has no cost a booking, and says so with what was spent', () => {
    expect(costOfWinning('tiktok', [{ campaign: '', amountPesewas: 500 }], [])).toEqual([{ part: 'channel:tiktok', unit: 'pesewas', value: null, why: 'no_bookings', top: 500, bottom: 0 }])
    expect(costOfWinning('tiktok', [{ campaign: '', amountPesewas: 500 }], [won('day_out', null, 0)])[1]).toMatchObject({ value: null, why: 'no_margin' })
  })
})
