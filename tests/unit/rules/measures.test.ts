import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lastDays, lastMonths, lastQuarter, measureWords, monthSoFar, no, refundsByPartner, share, sharesOf, tripKind, wholeMonths, WHY_NOT } from '../../../layers/rules/shared/measures/sums'
import { RULEBOOK, rulebookState } from '../../../layers/rules/shared/utils/rulebook'

/** The measures' own sums (#1087, D431). What they add up from the database is held to Reports by scripts/measures-check.mjs */
const work = readFileSync(join(__dirname, '../../../layers/rules/server/measures/work.ts'), 'utf8')
const table = work.slice(work.indexOf('export const MEASURES'))

describe('every rule\'s measure has one function (#1087)', () => {
  const wanted = RULEBOOK.flatMap(r => [r.measure, ...(r.also ? [r.also] : []), ...(r.forPlaybooks ? [r.forPlaybooks] : [])])
  const has = [...table.matchAll(/^ {2}([a-z0-9_]+): \{ work: (\w+)/gm)].map(m => ({ measure: m[1]!, fn: m[2]! }))
  /** Watched with no limit of its own, so no rule names it: how many people asked the guide to tell them (#1128, D516) */
  const WATCHED = ['guide_interest']
  it('each measure the rulebook names, and none besides but what is only watched', () => {
    expect(has.map(h => h.measure).sort()).toEqual([...wanted, ...WATCHED].sort())
    expect(wanted.filter(m => WATCHED.includes(m!))).toEqual([])
    expect(new Set(has.map(h => h.fn)).size).toBe(43)
  })
  it('a rule says Pending only while its function has nothing to give', () => {
    const body = (fn: string) => { const i = work.indexOf(`export async function ${fn}(`); return work.slice(i, work.indexOf('\n}\n', i)) }
    // Nothing to give: every line it returns is a `no()`. Taking no `Ask` isn't it, or R23 waited for years after the atlas answered (#1298)
    const nothing = (measure: string) => /\{\n {2}return \[(?:no\([^)]*\)(?:, )?)+\]$/.test(body(has.find(h => h.measure === measure)!.fn))
    const waits = RULEBOOK.filter(r => r.waits) // none since 31 Dec (R22 #1107, R24 and R25 #1110); the check stays for the next rule that waits
    expect(waits.filter(r => !nothing(r.measure)).map(r => r.id)).toEqual([])
    expect(RULEBOOK.filter(r => rulebookState(r) === 'measured' && nothing(r.measure)).map(r => r.id)).toEqual([])
  })
})

describe('the dates a measure is over', () => {
  it('ends on its day, that day included', () => {
    expect(lastDays('2026-11-30', 30)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(lastMonths('2026-11-30', 12)).toEqual({ from: '2025-12-01', to: '2026-11-30' })
    expect(lastMonths('2027-02-28', 12)).toEqual({ from: '2026-03-01', to: '2027-02-28' })
    expect(lastMonths('2028-02-29', 12)).toEqual({ from: '2027-03-01', to: '2028-02-29' })
    expect(lastMonths('2027-08-31', 6)).toEqual({ from: '2027-03-01', to: '2027-08-31' })
    expect(monthSoFar('2026-12-27')).toEqual({ from: '2026-12-01', to: '2026-12-27' })
  })
  it('whole months and quarters are ones that are over', () => {
    expect(wholeMonths('2026-12-27', 1)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(wholeMonths('2026-12-31', 1)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(wholeMonths('2027-01-15', 3)).toEqual({ from: '2026-10-01', to: '2026-12-31' })
    expect(lastQuarter('2026-12-30')).toEqual({ from: '2026-07-01', to: '2026-09-30' })
    expect(lastQuarter('2026-12-31')).toEqual({ from: '2026-10-01', to: '2026-12-31' })
    expect(lastQuarter('2027-02-10')).toEqual({ from: '2026-10-01', to: '2026-12-31' })
  })
})

describe('a share', () => {
  it('is hundredths of a percent, with what it is of', () => {
    expect(share('', 19_250, 100_000, 'no_sales')).toEqual({ part: '', unit: 'bp', value: 1925, top: 19_250, bottom: 100_000 })
    expect(share('', -500, 10_000, 'no_sales').value).toBe(-500)
  })
  it('of nothing says why, and never 0', () => {
    expect(share('', 0, 0, 'no_sales')).toEqual({ part: '', unit: 'bp', value: null, why: 'no_sales' })
    expect(share('', 0, 100, 'no_sales').value).toBe(0)
    // More went back than came in: not "nothing was sold", and what it was of stays
    expect(share('', 300, -200, 'no_sales', 'refunds_over_sales')).toEqual({ part: '', unit: 'bp', value: null, why: 'refunds_over_sales', top: 300, bottom: -200 })
    expect(share('', 300, 0, 'no_sales', 'refunds_over_sales').why).toBe('refunds_over_sales')
  })
  it('the whole is the largest one\'s', () => {
    expect(sharesOf('partner', new Map([['a', 100], ['b', 300], ['c', 0]]), 400, 'no_stops')).toEqual([
      { part: '', unit: 'bp', value: 7500, top: 300, bottom: 400 }, { part: 'partner:a', unit: 'bp', value: 2500, top: 100, bottom: 400 }, { part: 'partner:b', unit: 'bp', value: 7500, top: 300, bottom: 400 }
    ])
    expect(sharesOf('company', new Map(), 400, 'no_sales')).toEqual([{ part: '', unit: 'bp', value: 0, top: 0, bottom: 400 }])
    expect(sharesOf('company', new Map([['a', 5]]), 0, 'no_sales')).toEqual([no('', 'bp', 'no_sales')])
  })
})

describe('refunds by partner', () => {
  type Is = 'on' | 'declined' | 'off'
  const stop = (partner: string | null) => (amountPesewas: number, is: Is = 'on') => ({ partner, amountPesewas, is })
  const [boat, lunch, room] = [stop('boat'), stop('lunch'), stop(null)]
  const booking = (takenPesewas: number, refundedPesewas: number, stops: ReturnType<typeof boat>[], byGuest = false) => ({ byGuest, takenPesewas, refundedPesewas, stops })
  it('a partner\'s no ends the whole booking, and is that partner\'s alone', () => {
    // As answerLine() leaves it: the one who said no declined, everyone else's stop cancelled, everything refunded
    expect(refundsByPartner([booking(100_000, 100_000, [boat(60_000, 'off'), lunch(40_000, 'declined')])])).toEqual(new Map([
      ['boat', { takenPesewas: 60_000, refundedPesewas: 0 }], ['lunch', { takenPesewas: 40_000, refundedPesewas: 100_000 }]
    ]))
  })
  it('a stop taken off a booking that stands takes its own refund', () => {
    expect(refundsByPartner([booking(100_000, 60_000, [boat(60_000, 'off'), lunch(40_000)])])).toEqual(new Map([
      ['boat', { takenPesewas: 60_000, refundedPesewas: 60_000 }], ['lunch', { takenPesewas: 40_000, refundedPesewas: 0 }]
    ]))
  })
  it('a guest who changed their mind counts against nobody', () => {
    expect(refundsByPartner([booking(100_000, 50_000, [boat(60_000, 'off'), lunch(40_000, 'off')], true)])).toEqual(new Map([
      ['boat', { takenPesewas: 60_000, refundedPesewas: 0 }], ['lunch', { takenPesewas: 40_000, refundedPesewas: 0 }]
    ]))
  })
  it('a goodwill is shared over every stop, the host\'s own part belonging to no partner', () => {
    expect(refundsByPartner([booking(50_000, 10_000, [boat(25_000), room(75_000)])])).toEqual(new Map([['boat', { takenPesewas: 12_500, refundedPesewas: 2_500 }]]))
  })
  it('adds a partner\'s bookings up, and leaves out one with no price', () => {
    expect(refundsByPartner([booking(10_000, 0, [boat(10_000)]), booking(30_000, 6_000, [boat(30_000)]), booking(5_000, 5_000, [boat(0)])]))
      .toEqual(new Map([['boat', { takenPesewas: 40_000, refundedPesewas: 6_000 }]]))
  })
})

describe('what kind of trip a booking is', () => {
  it('goes by the first that fits', () => {
    const b = { company: false, hunt: false, group: false, nights: null }
    expect([b, { ...b, nights: 2 }, { ...b, nights: 2, group: true }, { ...b, group: true, hunt: true }, { company: true, hunt: true, group: true, nights: 1 }].map(tripKind))
      .toEqual(['day_out', 'weekend', 'group_trip', 'hunt', 'company_day'])
  })
})

describe('a value in words', () => {
  it('reads as a person would, and says why there is none', () => {
    expect([{ value: 1925, unit: 'bp' }, { value: 1_234_500, unit: 'pesewas' }, { value: 1, unit: 'days' }, { value: 30, unit: 'hours' }, { value: 435, unit: 'hundredths' }, { value: 1200, unit: 'count' }].map(w => measureWords(w as never)))
      .toEqual(['19.3%', 'GH₵12,345', '1 day', '30 hours', '4.35', '1,200'])
    expect(measureWords(no('', 'bp', 'no_sales'))).toBe(WHY_NOT.no_sales)
  })
})
