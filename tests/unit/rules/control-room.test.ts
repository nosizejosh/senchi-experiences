import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONTROL_JUDGES, CONTROL_ROOM_RULES, controlLines, controlTrendWords, controlWeek, gatesOf, nearBand, ruleControl, stopsOf, type ControlAsk, type ControlPart } from '../../../layers/rules/shared/utils/controlRoom'
import { limitsToUse, RULEBOOK } from '../../../layers/rules/shared/utils/rulebook'
import { WHY_NOT } from '../../../layers/rules/shared/measures/sums'
import { systemPageTo, SYSTEM_GROUPS } from '../../../layers/shared/app/utils/systemPages'

/** What each number says against its limit (#1088, D446). The limits are the rulebook's own defaults, so a colour here is the one a new database shows */
const limits = (id: string, more = {}) => limitsToUse(RULEBOOK.find(r => r.id === id)!, { ...more })
const p = (part: string, value: number | null, unit = 'bp', more: Partial<ControlPart> = {}): ControlPart => ({ part, name: null, value, unit, top: null, bottom: null, why: value == null ? 'no_sales' : null, words: value == null ? 'Nothing was sold in these dates' : String(value), ...more })
const ask = (id: string, parts: ControlPart[], more: Partial<ControlAsk> = {}): ControlAsk => ({ limits: limits(id), parts, day: '2027-05-10', minute: 700, nearPercent: 10, stopSoonDays: 60, ...more })
const state = (id: string, parts: ControlPart[], more: Partial<ControlAsk> = {}) => ruleControl(controlLines(id, ask(id, parts, more)))

describe('something to do in every open area (R23, #1298)', () => {
  // Two kinds in one area: the water has enough, craft has none to book
  const atlas = [p('', 5000, 'bp', { top: 1, bottom: 2 }), p('located:a:water', 3, 'count', { name: 'Senchi · On the water' }), p('bookable:a:water', 1, 'count', { name: 'Senchi · On the water' }), p('located:a:craft', 3, 'count', { name: 'Senchi · Craft' }), p('bookable:a:craft', 0, 'count', { name: 'Senchi · Craft' })]
  it('is red on a gap, and names each by its area and kind', () => {
    expect(controlLines('R23', ask('R23', atlas)).map(l => [l.part, l.state, l.label, l.value, l.limit])).toEqual([
      ['', 'red', 'Open areas and kinds with enough to do', '1 of 2', 'All of them'],
      ['bookable:a:craft', 'red', 'Senchi · Craft', '0 bookable', 'At least 1']
    ])
  })
  it('says the count that is short first: found before bookable', () => {
    const lines = controlLines('R23', ask('R23', [p('', 0, 'bp', { top: 0, bottom: 1 }), p('located:a:craft', 2, 'count'), p('bookable:a:craft', 0, 'count')]))
    expect(lines.slice(1).map(l => [l.part, l.value, l.limit])).toEqual([['located:a:craft', '2 found', 'At least 3']])
  })
  it('is green with every gap closed, held to the limits of the day', () => {
    const full = atlas.map(x => x.part === 'bookable:a:craft' ? { ...x, value: 1 } : x)
    expect(state('R23', full)).toBe('green')
    expect(state('R23', full, { limits: limits('R23', { located: 4 }) })).toBe('red')
  })
  it('has no colour with no area open', () => {
    expect(state('R23', [p('', null, 'bp', { why: 'no_areas' })])).toBe('none')
  })
})

describe('spotters\' tips (#1110, D509)', () => {
  it('R24 is red once one has waited past its days, and has no colour with none waiting', () => {
    const waits = (n: number) => state('R24', [p('', n, 'days'), p('answered', 3, 'days')])
    expect([waits(2), waits(8)]).toEqual(['green', 'red'])
    expect(state('R24', [p('', null, 'days', { why: 'no_tips' }), p('answered', null, 'days', { why: 'no_tips' })])).toBe('none')
  })
  it('R25 names the spotter over the share, and nobody at it', () => {
    const one = (bp: number) => controlLines('R25', ask('R25', [p('', bp, 'bp', { top: 1, bottom: 3 }), p('spotter:s1', bp, 'bp', { top: 1, bottom: 3, name: 'Ama K' }), p('earned:s1', 2000, 'pesewas', { name: 'Ama K' })]))
    expect(ruleControl(one(3333))).toBe('red')
    expect(one(3333).some(l => l.label.includes('Ama K') && l.state === 'red')).toBe(true)
    expect(one(1500).some(l => l.state === 'red')).toBe(false)
  })
})

describe('every rule has a colour', () => {
  it('each one that is measured is judged, and none that waits is', () => {
    expect(RULEBOOK.filter(r => !r.waits).map(r => r.id).filter(id => !CONTROL_JUDGES[id])).toEqual([])
    expect(RULEBOOK.filter(r => r.waits && CONTROL_JUDGES[r.id]).map(r => r.id)).toEqual([])
  })
  it('each judged measure lists what is behind it', () => {
    const src = readFileSync(join(__dirname, '../../../layers/rules/server/utils/controlRoomBehind.ts'), 'utf8')
    const table = src.slice(src.indexOf('const SOURCES'))
    const has = new Set([...table.matchAll(/^ {2}([a-z0-9_]+): /gm)].map(m => m[1]))
    // R35 is a block with nothing to count
    expect(RULEBOOK.filter(r => CONTROL_JUDGES[r.id] && r.id !== 'R35' && !has.has(r.also ?? r.measure)).map(r => r.id)).toEqual([])
  })
  it('has its page in the System menu', () => {
    expect(SYSTEM_GROUPS.flatMap(g => g.pages).map(x => systemPageTo('82brands', x))).toContain('/admin/82brands/system/control-room')
  })
})

describe('how close is close', () => {
  it('is a tenth of the limit, or of what is left to 100% when that is less', () => {
    expect(nearBand(4000, 10, 10_000)).toBe(400)
    expect(nearBand(9000, 10, 10_000)).toBe(100)
    expect(nearBand(14, 10, null)).toBeCloseTo(1.4)
  })
  it('a limit at most: 35.9% inside, 36% close, 40% close, 40.01% crossed', () => {
    expect([3590, 3600, 4000, 4001].map(v => state('R16', [p('', v)]))).toEqual(['green', 'amber', 'amber', 'red'])
  })
  it('a limit at least: 91% inside, 90.99% close, 90% close, 89.99% crossed', () => {
    expect([9100, 9099, 9000, 8999].map(v => state('R18', [p('', v)]))).toEqual(['green', 'amber', 'amber', 'red'])
  })
  it('0 turns amber off', () => {
    expect(state('R16', [p('', 4000)], { nearPercent: 0 })).toBe('green')
  })
})

describe('a missing number is never inside', () => {
  it('says why', () => {
    const [l] = controlLines('R1', ask('R1', [p('once_listed', null)]))
    expect(l).toMatchObject({ state: 'none', value: WHY_NOT.no_sales })
  })
  it('more back than came in is past any limit on a share', () => {
    expect(state('R5', [p('', null, 'bp', { why: 'refunds_over_sales', words: WHY_NOT.refunds_over_sales })])).toBe('red')
  })
  it('one line nobody can say about keeps the rule from inside, but doesn\'t hide a breach', () => {
    const fine = [p('bookings', 60, 'count'), p('company_days', 9, 'count'), p('months_above_break_even', 1, 'count'), p('quarter_kept', 2500)]
    const no = p('reserve', null, 'hundredths', { why: 'needs_cash', words: WHY_NOT.needs_cash })
    expect(state('R31', [...fine, p('reserve', 300, 'hundredths')])).toBe('green')
    expect(state('R31', [...fine, no])).toBe('none')
    expect(state('R31', [...fine.slice(0, 3), p('quarter_kept', 1700), no])).toBe('red')
  })
  it('a partner with nothing to count doesn\'t take the colour from the rest', () => {
    expect(state('R18', [p('', 9900), p('partner:x', null, 'bp', { why: 'no_asks', words: WHY_NOT.no_asks })])).toBe('green')
  })
  it('a limit nobody has set is watched, never held to 0', () => {
    expect(state('R10', [p('', 900_000, 'pesewas')])).toBe('watch')
    expect(state('R15', [p('', 0, 'count')])).toBe('watch')
  })
})

describe('each rule\'s own way', () => {
  it('R1 is held to the figure with the unlisted stops off, not to Reports\' newest days', () => {
    expect(state('R1', [p('', 2600), p('once_listed', 1950)])).toBe('red')
  })
  it('R2 has no limit before 2028, then 70%, then 55%', () => {
    expect(['2027-12-31', '2028-01-31', '2029-01-31'].map(day => state('R2', [p('', 6500)], { day }))).toEqual(['watch', 'amber', 'red'])
    // On 2 January the quarter is still October to December: the year before's, with the limit it had
    expect([['2028-01-02', 9000], ['2029-01-02', 6000]].map(([day, v]) => state('R2', [p('', v as number)], { day: day as string }))).toEqual(['watch', 'green'])
  })
  it('R2: costs and nothing kept to cover them is over, once there is a limit', () => {
    const none = p('', null, 'bp', { why: 'no_margin', words: WHY_NOT.no_margin, top: 5_000_000, bottom: 0 })
    expect([state('R2', [none], { day: '2028-06-30' }), state('R2', [none], { day: '2027-06-30' })]).toEqual(['red', 'none'])
  })
  it('names the lower line once it is crossed (R1, R3, R19)', () => {
    const limit = (id: string, parts: ControlPart[]) => controlLines(id, ask(id, parts))[0]!.limit
    expect([limit('R1', [p('once_listed', 1900)]), limit('R1', [p('once_listed', 1700)])]).toEqual(['At least 20.0%', 'Never under 18%: the floor'])
    expect([limit('R3', [p('', 150, 'hundredths')]), limit('R3', [p('', 90, 'hundredths')])]).toEqual(['At least 2.0 months', 'Ads pause under 1.0 months'])
    expect([limit('R19', [p('', 420, 'hundredths')]), limit('R19', [p('', 390, 'hundredths')])]).toEqual(['At least 4.50 stars', 'Think of a pause under 4.00 stars'])
  })
  it('names whose the largest share is, and leads to it (R7, R16)', () => {
    expect(controlLines('R16', ask('R16', [p('', 4500), p('partner:a', 1000, 'bp', { name: 'Afrikiko' }), p('partner:b', 4500, 'bp', { name: 'Dodi World' })]))[0]).toMatchObject({ part: 'partner:b', label: 'The largest partner, Dodi World', state: 'red' })
  })
  it('R29 isn\'t red while asking is switched off, and says its other half isn\'t built', () => {
    const reply = p('reply', null, 'hours', { why: 'not_built', words: WHY_NOT.not_built })
    expect(state('R29', [p('', 0), reply], { asking: false })).toBe('watch')
    expect(state('R29', [p('', 0), reply], { asking: true })).toBe('red')
    expect(controlLines('R29', ask('R29', [p('', 10_000), reply], { asking: true })).map(l => [l.state, !!l.unbuilt])).toEqual([['green', false], ['none', true]])
  })
  it('R19 says which part of it nobody measures', () => {
    expect(controlLines('R19', ask('R19', [p('', 480, 'hundredths'), p('triage', null, 'hours', { why: 'not_kept', words: WHY_NOT.not_kept })])).map(l => [l.label, l.state, !!l.unbuilt])).toEqual([['The lowest average', 'green', false], ['One or two stars, read by a person', 'none', true]])
    expect(state('R2', [p('', 6000)], { day: '2028-06-30' })).toBe('green')
  })
  it('R4 warns at 60%, and names the second warning once past it', () => {
    expect(state('R4', [p('guest_price', 44_999_999, 'pesewas'), p('margin', 100, 'pesewas')])).toBe('amber')
    const [first] = controlLines('R4', ask('R4', [p('guest_price', 45_000_000, 'pesewas')]))
    expect(first).toMatchObject({ state: 'red', limit: 'Warn at GH₵450,000, 60% of GH₵750,000' })
    expect(controlLines('R4', ask('R4', [p('guest_price', 61_000_000, 'pesewas')]))[0]!.limit).toContain('80%')
  })
  it('R5 names the partner that crossed its own line', () => {
    const [l] = controlLines('R5', ask('R5', [p('', 100), p('partner:a', 510, 'bp', { name: 'Dodi World' }), p('partner:b', 10)]))
    expect(l).toMatchObject({ state: 'red', label: 'Refunds, Dodi World', limit: 'At most 5.0%' })
  })
  it('R6: a company that owes with no credit limit left is past it', () => {
    expect(state('R6', [p('', 0, 'days'), p('company:a', 0, 'days'), p('used:a', null, 'bp', { why: 'no_limit', words: WHY_NOT.no_limit })])).toBe('red')
    expect(state('R6', [p('', 14, 'days')])).toBe('amber')
    expect(state('R6', [p('', 15, 'days')])).toBe('red')
  })
  it('R8 is a breach only after seven days in a row', () => {
    const over = [p('channel:ig', 9000, 'pesewas'), p('share:ig', 3000)]
    const fine = [p('channel:ig', 4000, 'pesewas'), p('share:ig', 1000)]
    const [six] = controlLines('R8', ask('R8', over, { days: [...Array<ControlPart[]>(6).fill(over), fine] }))
    expect(six).toMatchObject({ state: 'amber', why: 'Over for 6 days; it is a breach after 7' })
    expect(state('R8', over, { days: Array<ControlPart[]>(7).fill(over) })).toBe('red')
    // Six days on record, all of them over, aren't seven
    expect(state('R8', over, { days: Array<ControlPart[]>(6).fill(over) })).toBe('amber')
  })
  it('R8 holds a kind to its cedis only while its share can\'t be measured, and ads that won nothing to a day out\'s', () => {
    const seven = (d: ControlPart[]) => ({ days: Array<ControlPart[]>(7).fill(d) })
    const none = p('day_out_share:ig', null, 'bp', { why: 'no_margin' })
    const cost = [p('channel:ig', 16_000, 'pesewas'), p('day_out:ig', 16_000, 'pesewas')]
    expect(state('R8', [...cost, none], seven([...cost, none]))).toBe('red')
    const known = [...cost, p('share:ig', 1000), p('day_out_share:ig', 1000)]
    expect(state('R8', known, seven(known))).toBe('green')
    // One kind can cost too much while the channel as a whole doesn't
    const hidden = [p('channel:ig', 9000, 'pesewas'), p('share:ig', 1500), p('weekend:ig', 9000, 'pesewas'), p('weekend_share:ig', 8000), p('campaign:ig:easter', 9000, 'pesewas')]
    expect(controlLines('R8', ask('R8', hidden, seven(hidden))).map(l => [l.part, l.state])).toEqual([['weekend_share:ig', 'red'], ['share:ig', 'green'], ['campaign:ig:easter', 'watch']])
    const lost = [p('channel:ig', 10_000, 'pesewas'), p('share:ig', null, 'bp', { why: 'no_margin', top: 10_000, bottom: -500 }), p('day_out:ig', 10_000, 'pesewas'), p('day_out_share:ig', null, 'bp', { why: 'no_margin', top: 10_000, bottom: -500 })]
    expect(state('R8', lost, seven(lost))).toBe('red')
    const nothing = [p('channel:ig', null, 'pesewas', { why: 'no_bookings', top: 20_000, bottom: 0 })]
    expect(state('R8', nothing, seven(nothing))).toBe('red')
  })
  it('R12 and R19 read in their own words', () => {
    expect(controlLines('R12', ask('R12', [p('', 25, 'hundredths')]))[0]).toMatchObject({ state: 'red', value: '2.5 for every 10 trips', limit: 'At least 3.0 for every 10 trips' })
    expect(controlLines('R19', ask('R19', [p('', 452, 'hundredths')]))[0]).toMatchObject({ state: 'amber', value: '4.52 stars' })
    expect(controlTrendWords('R3', 240, 'hundredths')).toBe('2.4 months')
  })
  it('R15 is held to the part of the month that has gone', () => {
    const l = limitsToUse(RULEBOOK.find(r => r.id === 'R15')!, { companyDays: 4 })
    const on = (day: string, n: number) => ruleControl(controlLines('R15', { ...ask('R15', [p('', n, 'count')]), limits: l, day }))
    expect([on('2027-04-01', 0), on('2027-04-15', 5), on('2027-04-15', 6), on('2027-04-30', 11)]).toEqual(['green', 'red', 'amber', 'red'])
  })
  it('R26 is close until the time to confirm by, then crossed', () => {
    const one = [p('', 1, 'count', { top: 1, bottom: 4 })]
    expect(state('R26', one, { minute: 17 * 60 + 59 })).toBe('amber')
    expect(state('R26', one, { minute: 18 * 60 })).toBe('red')
    expect(state('R26', [p('', 0, 'count')], { minute: 1300 })).toBe('green')
  })
  it('R27 is close until the morning\'s check, then crossed; an early start from the evening\'s (#1112)', () => {
    const one = [p('', 1, 'count', { bottom: 2 })]
    expect([state('R27', one, { minute: 449 }), state('R27', one, { minute: 450 })]).toEqual(['amber', 'red'])
    const early = [p('', 0, 'count'), p('early:a', 1, 'count')]
    expect([state('R27', early, { minute: 1079 }), state('R27', early, { minute: 1080 })]).toEqual(['amber', 'red'])
    expect(state('R27', [p('', 0, 'count')], { minute: 1300 })).toBe('green')
  })
  it('R32 is crossed at the cap, and a desk that may spend nothing isn\'t at it', () => {
    const caps = { concierge: 50_000, 'desk:sales': 0 }
    expect(state('R32', [p('concierge', 50_000, 'pesewas'), p('desk:sales', 0, 'pesewas')], { caps })).toBe('red')
    expect(state('R32', [p('concierge', 100, 'pesewas'), p('desk:sales', 0, 'pesewas')], { caps })).toBe('green')
  })
  it('R33: a desk with no run on file keeps the rule from inside', () => {
    const mark = { percent: 95, wrongPrices: 0 }
    expect(state('R33', [p('desk:guests', 9900), p('desk:sales', null, 'bp', { why: 'not_tested' })], { mark })).toBe('none')
    expect(state('R33', [p('desk:guests', 9900), p('wrong_prices:guests', 1, 'count')], { mark })).toBe('red')
  })
  it('R34: a call that was refused is to read, not a breach', () => {
    expect(state('R34', [p('', 3, 'count'), p('desk:sales', 3, 'count')])).toBe('amber')
  })
  it('R36 holds one channel and direct to their own lines', () => {
    expect(controlLines('R36', ask('R36', [p('direct', 7000), p('channel:airbnb', 3100)]))[0]).toMatchObject({ state: 'red', part: 'channel:airbnb' })
    expect(state('R36', [p('direct', 5900), p('channel:airbnb', 1000)])).toBe('red')
  })
})

describe('the gates', () => {
  const parts = [p('g1_bookings', 20, 'count'), p('g1_company_days', 4, 'count'), p('g1_ratings', 40, 'count'), p('g1_kept', 2000)]
  it('says how far each part is, and never more than all of it', () => {
    const [g1] = gatesOf(limits('R30'), parts)
    expect(g1!.needs.map(n => [n.far, n.done])).toEqual([[0.5, false], [1, true], [1, true], [1, true]])
    expect(g1!.far).toBe(0.875)
    expect(g1!.met).toBe(false)
  })
  it('one nobody can say about is none of the way, and VAT is a person\'s to say', () => {
    const g3 = gatesOf(limits('R30'), [p('g3_sales', 50_000_000, 'pesewas'), p('g3_days_without_owner', null, 'days', { why: 'not_kept', words: WHY_NOT.not_kept })])[2]!
    expect(g3.needs.map(n => n.done)).toEqual([true, false, false])
    expect(g3.met).toBe(false)
  })
  it('has no ticks once its numbers are out of date', () => {
    const old = gatesOf(limits('R30'), parts, 'Last worked out for 2027-05-01, so it is out of date')
    expect(old.flatMap(g => g.needs).some(n => n.done || n.have !== 'Not known')).toBe(false)
    expect(old[0]!.needs[0]!.why).toContain('out of date')
  })
  it('is watched, never red', () => {
    expect(state('R30', [])).toBe('watch')
  })
})

describe('the stop rules', () => {
  const short = [p('bookings', 39, 'count'), p('company_days', 9, 'count'), p('months_above_break_even', 0, 'count'), p('quarter_kept', 2500), p('reserve', 300, 'hundredths')]
  const first = (day: string, parts: ControlPart[], onDate?: ControlAsk['onDate']) => stopsOf({ limits: limits('R31'), parts, day, nearPercent: 10, stopSoonDays: 60, onDate })[0]!
  it('is watched, close within 60 days, crossed on its date', () => {
    expect(['2027-07-31', '2027-08-01', '2027-09-29', '2027-09-30'].map(d => first(d, short).state)).toEqual(['watch', 'amber', 'amber', 'red'])
    expect(first('2027-08-01', short).daysLeft).toBe(60)
  })
  it('is judged on what was there on the date: later bookings don\'t undo it', () => {
    const now = [p('bookings', 80, 'count'), ...short.slice(1)]
    expect(first('2027-11-01', now, () => short)).toMatchObject({ state: 'red', value: '39 of 40 paid bookings, 9 of 4 company days' })
    expect(first('2027-11-01', short, () => now).state).toBe('green')
  })
  it('leads to the bookings of the day it is judged on', () => {
    const now = [p('bookings', 80, 'count'), ...short.slice(1)]
    expect(first('2027-11-01', now, () => short).day).toBe('2027-09-30')
    expect(first('2027-08-01', short).day).toBeNull()
  })
  it('counts the days left from today, not from the day the numbers are of', () => {
    const on = (day: string, today: string) => { const s = stopsOf({ limits: limits('R31'), parts: short, day, today, nearPercent: 10, stopSoonDays: 60 })[0]!; return [s.daysLeft, s.state] }
    expect([on('2027-09-28', '2027-09-29'), on('2027-09-29', '2027-09-30'), on('2027-09-30', '2027-10-01')]).toEqual([[1, 'amber'], [0, 'amber'], [-1, 'red']])
  })
  it('says so when nothing was kept for the date', () => {
    expect(first('2027-11-01', short, () => null)).toMatchObject({ state: 'red', why: 'As it is now: nothing was kept for the date itself' })
  })
})

describe('the week', () => {
  it('is the last seven days that ended on the day chosen', () => {
    // 28 December 2026 is a Monday
    expect(controlWeek('2026-12-28', 6)).toEqual({ from: '2026-12-20', to: '2026-12-26' })
    expect(controlWeek('2026-12-26', 6)).toEqual({ from: '2026-12-20', to: '2026-12-26' })
    expect(controlWeek('2026-12-28', 0)).toEqual({ from: '2026-12-21', to: '2026-12-27' })
  })
  it('ends on Saturday unless someone changes it', () => {
    expect(CONTROL_ROOM_RULES.defaults.weekEnds).toBe('6')
  })
})
