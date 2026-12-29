import { describe, expect, it } from 'vitest'
import { controlLines, ruleControl, type ControlPart } from '../../../layers/rules/shared/utils/controlRoom'
import { paperDue, paperNotice, reviewDue } from '../../../layers/rules/shared/utils/riskDates'
import { byScore, monthsOn, PAPER_SEEDS, paperProblem, paperWords, reasonProblem, RISK_SEEDS, riskProblem, riskScore, riskState, tidyRisk, type PaperInput, type RiskInput } from '../../../layers/rules/shared/utils/riskRegister'
import { businessRule, limitsToUse, RULEBOOK } from '../../../layers/rules/shared/utils/rulebook'

/** The register's own rules (#1125, D447, D448) */
const fine: RiskInput = { name: 'Fuel runs out', category: 'supply', likelihood: 2, impact: 3, ownerId: null, warningRules: ['R26'], signs: null, mitigations: 'Fill up the day before.' }

describe('the plan\'s risks', () => {
  it('are the sixteen, with the plan\'s scores', () => {
    expect(RISK_SEEDS).toHaveLength(16)
    expect(RISK_SEEDS.map(riskScore)).toEqual([20, 16, 15, 12, 12, 12, 12, 12, 12, 10, 10, 9, 8, 8, 8, 8])
    expect(new Set(RISK_SEEDS.map(r => r.seed)).size).toBe(16)
  })
  it('each pass their own check and name only rules there are', () => {
    expect(RISK_SEEDS.map(r => riskProblem({ ...r, ownerId: null })).filter(Boolean)).toEqual([])
    expect(RISK_SEEDS.flatMap(r => r.warningRules).filter(id => !businessRule(id))).toEqual([])
  })
  it('with no rule to warn of it, each says in words what would', () => {
    expect(RISK_SEEDS.filter(r => !r.warningRules.length && !r.signs).map(r => r.name)).toEqual([])
  })
  it('come with the papers Josh was asked about, none with a date nobody gave', () => {
    expect(PAPER_SEEDS.map(p => p.name)).toEqual(['Tourism licence', 'Data protection registration', 'Insurance', 'Tax filings'])
    expect(PAPER_SEEDS.some(p => 'lapsesOn' in p)).toBe(false)
  })
})

describe('a risk\'s colour', () => {
  it('is red when any of its rules is, whatever else and whatever its score', () => {
    expect(riskState(['green', 'none', 'red'])).toBe('red')
    expect(riskState(['green', 'amber'])).toBe('amber')
    expect(riskState(['green', 'green'])).toBe('green')
  })
  it('isn\'t inside while one of its rules has no number, or with no rule at all', () => {
    expect(riskState(['green', 'none'])).toBe('none')
    expect(riskState([])).toBe('watch')
  })
  it('is sorted by score; of two alike the worse colour first', () => {
    const r = (name: string, likelihood: number, impact: number, state: 'red' | 'green') => ({ name, likelihood, impact, state })
    expect([r('A', 2, 2, 'red'), r('B', 3, 4, 'green'), r('C', 4, 3, 'red')].sort(byScore).map(x => x.name)).toEqual(['C', 'B', 'A'])
  })
})

describe('when something is due', () => {
  it('a review on the 36th day, a paper from 30 days before', () => {
    expect([35, 36].map(d => reviewDue(d, 35))).toEqual([false, true])
    expect([31, 30, 0, -1].map(d => paperDue(d, 30))).toEqual([false, true, true, true])
  })
  it('R38 turns red on the same days a task opens', () => {
    const limits = limitsToUse(RULEBOOK.find(r => r.id === 'R38')!, {})
    const part = (part: string, value: number | null): ControlPart => ({ part, name: 'It', value, unit: 'days', top: null, bottom: null, why: value == null ? 'no_date' : null, words: value == null ? 'It needs a date' : String(value) })
    const on = (...parts: ControlPart[]) => controlLines('R38', { limits, parts, day: '2027-05-10', minute: 0, nearPercent: 10, stopSoonDays: 60 })
    for (const d of [1, 31, 32, 35, 36, 80]) expect([d, ruleControl(on(part('risk:a', d))) === 'red']).toEqual([d, reviewDue(d, 35)])
    for (const d of [-3, 0, 1, 30, 31, 33, 34, 200]) expect([d, ruleControl(on(part('paper:a', d))) === 'red']).toEqual([d, paperDue(d, 30)])
    expect([33, 34].map(d => ruleControl(on(part('paper:a', d))))).toEqual(['amber', 'green'])
    expect(on(part('paper:a', -3))[0]!.value).toBe('Lapsed 3 days ago')
  })
  it('a paper with no date keeps R38 from inside, and never hides one that lapsed', () => {
    const limits = limitsToUse(RULEBOOK.find(r => r.id === 'R38')!, {})
    const none: ControlPart = { part: 'paper:a', name: 'Insurance', value: null, unit: 'days', top: null, bottom: null, why: 'no_date', words: 'It needs a date' }
    const p = (part: string, value: number): ControlPart => ({ ...none, part, value, why: null, words: '' })
    const on = (parts: ControlPart[]) => ruleControl(controlLines('R38', { limits, parts, day: '2027-05-10', minute: 0, nearPercent: 10, stopSoonDays: 60 }))
    expect(on([none, p('risk:a', 2), p('paper:b', 300)])).toBe('none')
    expect(on([none, p('paper:b', -1)])).toBe('red')
  })
  it('one that comes round often is flagged for a third of its time at most, or it would never be clear', () => {
    expect([null, 1, 2, 3, 12].map(m => paperNotice(30, m))).toEqual([30, 10, 20, 30, 30])
    // Filed on 28 February and next due on 28 March: 28 days, and not due again already
    expect(paperDue(28, paperNotice(30, 1))).toBe(false)
    const limits = limitsToUse(RULEBOOK.find(r => r.id === 'R38')!, {})
    const monthly = (value: number): ControlPart => ({ part: 'paper:a', name: 'VAT', value, unit: 'days', top: null, bottom: 1, why: null, words: '' })
    const on = (d: number) => controlLines('R38', { limits, parts: [monthly(d)], day: '2027-05-10', minute: 0, nearPercent: 10, stopSoonDays: 60 })[0]!
    expect([28, 11, 10].map(d => on(d).state)).toEqual(['green', 'amber', 'red'])
    expect(on(10).limit).toBe('Said 10 days before')
  })
  it('says how long in words', () => {
    expect([-2, -1, 0, 1, 12].map(paperWords)).toEqual(['Lapsed 2 days ago', 'Lapsed 1 day ago', 'Lapses today', 'Lapses in 1 day', 'Lapses in 12 days'])
  })
  it('a month\'s last day stays the last, however short the months between', () => {
    let d = '2027-01-31'
    expect(Array.from({ length: 4 }, () => (d = monthsOn(d, 1)))).toEqual(['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31'])
  })
  it('comes round on the same day, or a shorter month\'s last', () => {
    expect([monthsOn('2027-04-30', 12), monthsOn('2027-01-31', 1), monthsOn('2028-02-29', 12), monthsOn('2027-11-15', 3)]).toEqual(['2028-04-30', '2027-02-28', '2029-02-28', '2028-02-15'])
  })
})

describe('what may be typed', () => {
  it('a fine one passes; each field is refused with its own words', () => {
    expect(riskProblem(fine)).toBeNull()
    expect(riskProblem({ ...fine, likelihood: 6 })).toBe('How likely: 1 to 5.')
    expect(riskProblem({ ...fine, impact: 2.5 })).toBe('How bad: 1 to 5.')
    expect(riskProblem({ ...fine, warningRules: ['R99'] })).toBe('There is no rule R99.')
    expect(riskProblem({ ...fine, name: 'No' })).toContain('Name it')
    expect(riskProblem({ ...fine, mitigations: '' })).toContain('Say what is done')
    expect(riskProblem({ ...fine, category: 'constructor' as never })).toBe('Choose what kind of risk it is.')
  })
  it('tidies rule ids, and keeps one of each', () => {
    expect(tidyRisk({ ...fine, warningRules: [' r26', 'R26', 'r1 '] }).warningRules).toEqual(['R26', 'R1'])
  })
  it('a paper\'s day is one on the calendar', () => {
    const p: PaperInput = { name: 'Insurance', kind: 'insurance', lapsesOn: '2027-02-28', everyMonths: 12, ownerId: null, note: null }
    expect(paperProblem(p)).toBeNull()
    expect(paperProblem({ ...p, lapsesOn: null, everyMonths: null })).toBeNull()
    expect(paperProblem({ ...p, lapsesOn: '2027-02-30' })).toBe('That day isn\'t on the calendar.')
    expect(paperProblem({ ...p, everyMonths: 61 })).toContain('every 1 to 60 months')
  })
  it('a reason is asked for', () => {
    expect([reasonProblem(null), reasonProblem('  a '), reasonProblem('Quarterly look')]).toEqual(['Say why, in a few words.', 'Say why, in a few words.', null])
  })
})
