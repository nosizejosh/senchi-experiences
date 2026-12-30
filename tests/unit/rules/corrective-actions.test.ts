import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import * as schema from '../../../server/database/schema'
import { noticeData, PAYSTACK_EVENTS } from '../../../layers/booking/shared/utils/settle'
import { controlLines, ruleControl, type ControlPart } from '../../../layers/rules/shared/utils/controlRoom'
import {
  canRecur, clocksOf, CORRECTIVE_CAUSES, CORRECTIVE_KINDS, CORRECTIVE_RULES, CORRECTIVE_STEPS, correctiveOwners, DONE_BY_HAND, dueAt, heldAfterDays, isLate, isPullRequest, KIND_LIST, LASTING, namesIn, nextStep, ruleTroubles, wordsProblem
} from '../../../layers/rules/shared/utils/correctiveAction'
import { limitsToUse, PLATFORM_OWNER, RULEBOOK } from '../../../layers/rules/shared/utils/rulebook'
import { newsIn, scanIssues } from '../../../layers/rules/server/utils/correctiveActionScan'
import { checkRules, rulesAsMade } from '../../../layers/shared/shared/utils/ruleSettings'

/** Corrective and preventive actions (#1126, D478, D479): the pure rules, on R37's own limits */
const clocks = clocksOf(limitsToUse(RULEBOOK.find(r => r.id === 'R37')!, {}))
const at = (iso: string) => new Date(iso)
const root = join(__dirname, '../../..')

describe('the clocks are R37\'s', () => {
  const opened = at('2027-03-01T10:00:00Z')
  const due = (step: string, checkFrom: Date | null = null) => dueAt({ step, openedAt: opened, checkFrom }, clocks)?.toISOString() ?? null
  it('contain in 24 hours, cause in 7 days, closed in 30', () => {
    expect([due('contain'), due('cause'), due('correct'), due('prevent')]).toEqual(['2027-03-02T10:00:00.000Z', '2027-03-08T10:00:00.000Z', '2027-03-31T10:00:00.000Z', '2027-03-31T10:00:00.000Z'])
    expect([due('held'), due('void')]).toEqual([null, null])
  })
  it('is late from the moment after', () => {
    const a = { step: 'contain', openedAt: opened, checkFrom: null }
    expect([isLate(a, clocks, at('2027-03-02T10:00:00Z')), isLate(a, clocks, at('2027-03-02T10:00:01Z'))]).toEqual([false, true])
  })
  it('is looked at again 30 days after it closed, the days between R37\'s two limits, and never the same day', () => {
    expect(heldAfterDays(clocks)).toBe(30)
    expect(heldAfterDays({ ...clocks, closeDays: 60 })).toBe(1)
  })
  it('one closed early has until day 60; one closed late isn\'t late twice for it', () => {
    expect(due('check', at('2027-04-05T10:00:00Z'))).toBe('2027-04-30T10:00:00.000Z')
    expect(due('check', at('2027-05-10T10:00:00Z'))).toBe('2027-05-11T10:00:00.000Z')
  })
  it('the steps go in order and the last closes it', () => {
    expect(DONE_BY_HAND.map(nextStep)).toEqual(['cause', 'correct', 'prevent', 'check'])
  })
})

describe('a rule over its limit', () => {
  const now = { redDays: 14, breaches: 3, breachDays: 90 }
  const s = () => now
  const on = (from: string, n: number) => new Date(Date.parse(`${from}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const days = (from: string, n: number, state = 'red') => Array.from({ length: n }, (_, i) => ({ day: on(from, i), state }))
  const cross = (...from: string[]) => from.flatMap(d => [...days(d, 1), ...days(on(d, 1), 1, 'clear')])
  it('fires on the 14th day in a row, and only once for the run', () => {
    expect(ruleTroubles(days('2027-03-01', 13), s)).toEqual([])
    expect(ruleTroubles(days('2027-03-01', 14), s)).toEqual([{ key: 'long:2027-03-01', on: '2027-03-14', how: 'long', count: 14 }])
    expect(ruleTroubles(days('2027-03-01', 200), s).map(t => t.key)).toEqual(['long:2027-03-01'])
  })
  it('a clear day starts the count again; one nobody could say about neither breaks it nor counts', () => {
    expect(ruleTroubles([...days('2027-03-01', 10), ...days('2027-03-11', 1, 'clear'), ...days('2027-03-12', 10)], s)).toEqual([])
    const gap = [...days('2027-03-01', 10), ...days('2027-03-11', 5, 'unknown')]
    expect(ruleTroubles([...gap, ...days('2027-03-16', 3)], s)).toEqual([])
    expect(ruleTroubles([...gap, ...days('2027-03-16', 4)], s)).toEqual([{ key: 'long:2027-03-01', on: '2027-03-19', how: 'long', count: 14 }])
    // Days the app was off have no row at all
    expect(ruleTroubles([...days('2027-03-01', 1), ...days('2027-03-14', 1)], s)).toEqual([])
  })
  it('fires on the third crossing within 90 days, not on a third further apart', () => {
    expect(ruleTroubles(cross('2027-03-01', '2027-03-20', '2027-05-29'), s).map(t => t.key)).toEqual(['often:2027-05-29'])
    expect(ruleTroubles(cross('2027-03-01', '2027-03-20', '2027-05-30'), s)).toEqual([])
    // A fourth soon after is news too
    expect(ruleTroubles(cross('2027-03-01', '2027-03-20', '2027-04-10', '2027-04-20'), s).map(t => t.key)).toEqual(['often:2027-04-10', 'often:2027-04-20'])
  })
  it('a lower number reaches into nothing that is over, and counts for a run still going', () => {
    const lowered = (day: string) => day < '2027-04-01' ? now : { ...now, redDays: 5, breaches: 2 }
    expect(ruleTroubles([...days('2027-03-01', 8), ...days('2027-03-09', 30, 'clear')], lowered)).toEqual([])
    expect(ruleTroubles([...cross('2027-02-01', '2027-02-20'), ...days('2027-02-22', 40, 'clear')], lowered)).toEqual([])
    expect(ruleTroubles(days('2027-03-28', 5), lowered)).toEqual([{ key: 'long:2027-03-28', on: '2027-04-01', how: 'long', count: 5 }])
  })
  it('after a fix only a later day fires, and a rule that never went back is counted from the day after', () => {
    const all = days('2027-03-01', 30)
    expect(ruleTroubles(all, s, '2027-03-16')).toEqual([{ key: 'long:2027-03-17', on: '2027-03-30', how: 'long', count: 14 }])
    expect(ruleTroubles(all, s, '2027-03-17')).toEqual([])
    expect(ruleTroubles(days('2027-03-01', 14), s, '2027-03-20')).toEqual([])
  })
  it('one more crossing after a fix is the same trigger again while the earlier ones are inside the window', () => {
    const three = cross('2027-03-01', '2027-03-20', '2027-04-10')
    expect(ruleTroubles(three, s, '2027-04-12')).toEqual([])
    expect(ruleTroubles([...three, ...cross('2027-05-01')], s, '2027-04-12').map(t => t.key)).toEqual(['often:2027-05-01'])
    expect(ruleTroubles([...three, ...cross('2027-07-15')], s, '2027-04-12')).toEqual([])
  })
})

describe('what is typed names no guest', () => {
  const long = 'The boat left without them, so I rang the pier.'
  it('says enough to mean something, and holds no contact', () => {
    expect(wordsProblem('Fixed', false)).toMatch(/sentence/)
    expect(wordsProblem(long, false)).toBeNull()
    expect(wordsProblem(long, true)).toMatch(/phone numbers/)
    expect(wordsProblem('x'.repeat(1001), false)).toMatch(/1000/)
  })
  it('nor the booking\'s guest by name, whole or in part, however it was typed', () => {
    for (const t of ['I rang Ama Mensah back', 'ama mensah was left behind', 'Mensah was not told', 'AMA was cross']) expect(namesIn(t, ['ama  Mensah']), t).toBe(true)
    for (const t of ['The Amanfrom road was shut', 'The boat left early', 'It rained in ama']) expect(namesIn(t, ['Ama Mensah']), t).toBe(false)
    expect(namesIn('Anything', ['', 'K'])).toBe(false)
    // An accent is a letter, so a name isn't found inside another
    expect(namesIn('Aménia came', ['Am Baah'])).toBe(false)
  })
})

describe('a pull request is one of ours', () => {
  it.each([['https://github.com/a/b/pull/12', true], ['https://github.com/a/renamed.b/pull/12', true], ['https://github.com/a/b/pull/12/files', false], ['https://github.com/ab/c/pull/12', false], ['https://github.com/a/b/c/pull/12', false], ['http://github.com/a/b/pull/12', false], ['https://github.com/a/b/issues/12', false]])('%s: %s', (url, ok) => {
    expect(isPullRequest(url, 'https://github.com/a')).toBe(ok)
  })
})

describe('the security scan\'s issues', () => {
  const [a, b, c] = ['s-0000000000000001', 'c-0000000000000002', 'd-0000000000000003']
  const issue = (number: number, body: string, more = {}) => ({ number, created_at: '2027-03-01T05:00:00Z', body, ...more })
  it('are read for their marks alone: not a scan that didn\'t run, a pull request, or one closed as no danger', () => {
    expect(scanIssues([
      issue(1, `words\n<!-- security-scan: ${a} ${b} x-code -->`), issue(2, '<!-- security-scan: x-secrets -->'), issue(3, 'none'),
      issue(4, `<!-- security-scan: ${c} -->`, { state_reason: 'not_planned' }), issue(5, `<!-- security-scan: ${c} -->`, { pull_request: {} })
    ])).toEqual([{ number: 1, createdAt: at('2027-03-01T05:00:00Z'), findings: [a, b] }])
  })
  const seen = (day: string, findings = [a]) => ({ number: 9, createdAt: at(`${day}T05:00:00Z`), findings })
  it('are news only for what no record has', () => {
    expect(newsIn(seen('2027-03-01', [a, b]), [])).toEqual({ back: [], fresh: [a, b] })
    expect(newsIn(seen('2027-03-02', [a, b]), [{ findings: [a], closedAt: null, waits: false }])).toEqual({ back: [], fresh: [b] })
  })
  it('a finding listed after its record closed came back; an issue from before it closed says nothing', () => {
    const closed = { findings: [a], closedAt: at('2027-03-05T00:00:00Z'), waits: true }
    expect(newsIn(seen('2027-03-08'), [closed])).toEqual({ back: [a], fresh: [] })
    expect(newsIn(seen('2027-03-04'), [closed])).toEqual({ back: [], fresh: [] })
    // Long after it was shown to hold, it is a failure of its own
    expect(newsIn(seen('2027-08-08'), [{ ...closed, waits: false }])).toEqual({ back: [], fresh: [a] })
  })
})

describe('a chargeback\'s notice', () => {
  const notice = { id: 358950, refund_amount: 62000, currency: 'GHS', status: 'awaiting-merchant-feedback', transaction: { id: 42, reference: 'SNCH-7KQ2MD-1', amount: 70000, authorization: { last4: '4081' } }, customer: { email: 'ama@example.com', phone: '0244000000', first_name: 'Ama' }, bin: '408408', last4: '4081' }
  it('is kept, by its payment and amount, and nothing about the guest', () => {
    expect(PAYSTACK_EVENTS).toContain('charge.dispute.create')
    const n = noticeData('charge.dispute.create', notice)
    expect([n.key, n.reference, n.data.amount, n.data.transactionId]).toEqual(['charge.dispute.create:358950', 'SNCH-7KQ2MD-1', 62000, 42])
    expect(JSON.stringify(n)).not.toMatch(/ama|0244|4081|408408/i)
  })
  it('with no amount of its own is for the whole payment', () => {
    expect(noticeData('charge.dispute.create', { ...notice, refund_amount: null }).data.amount).toBe(70000)
  })
})

describe('R37 in the control room', () => {
  const p = (part: string, value: number): ControlPart => ({ part, name: null, value, unit: 'count', top: null, bottom: null, why: null, words: String(value) })
  const lines = (...parts: ControlPart[]) => controlLines('R37', { limits: limitsToUse(RULEBOOK.find(r => r.id === 'R37')!, {}), parts, day: '2027-05-10', minute: 0, nearPercent: 10, stopSoonDays: 60 })
  it('is inside with none late, and crossed as soon as one clock has run out', () => {
    expect(ruleControl(lines(p('', 0), p('open', 4), p('recurred', 1), p('late_contain', 0)))).toBe('green')
    const [first] = lines(p('', 1), p('open', 4), p('recurred', 1), p('late_contain', 1))
    expect([first!.state, first!.label, first!.limit]).toEqual(['red', 'Not contained in time', 'Within 24 hours'])
  })
  it('shows open, late and come back', () => {
    expect(lines(p('', 6), p('open', 9), p('recurred', 2)).map(l => `${l.label} ${l.value} ${l.state}`)).toEqual(['Running late 6 red', 'Open 9 watch', 'Came back after they were closed 2 watch'])
  })
})

describe('the lists', () => {
  it('the database allows each kind, step, cause and lasting thing the code has, and no other', () => {
    const checks = getTableConfig(schema.correctiveAction).checks
    const sqlOf = (name: string) => JSON.stringify(checks.find(c => c.name === name)!.value.queryChunks.map(q => (q as { value?: unknown }).value ?? ''))
    const words = (name: string) => [...sqlOf(name).matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort()
    expect(words('corrective_action_kind_check')).toEqual([...KIND_LIST].sort())
    expect(words('corrective_action_step_check')).toEqual(Object.keys(CORRECTIVE_STEPS).sort())
    expect(words('corrective_action_cause_check')).toEqual(Object.keys(CORRECTIVE_CAUSES).sort())
    expect(words('corrective_action_changed_check')).toEqual(Object.keys(LASTING).sort())
  })
  it('two "something else"s have nothing in common', () => {
    expect(Object.keys(CORRECTIVE_CAUSES).filter(c => !canRecur(c))).toEqual(['something_else'])
  })
  it('the settings start as Josh chose, inside their bounds', () => {
    expect(checkRules(CORRECTIVE_RULES, CORRECTIVE_RULES.defaults)).toEqual({ settings: { stars: 2, refundCedis: 500, redDays: 14, breaches: 3, breachDays: 90, causeTimes: 3, causeDays: 90 } })
  })
  it('one owner who leaves gives back their own kind, and nobody else\'s', () => {
    const saved = { ...correctiveOwners([], 'Josh').defaults, security: 'gone', rating: 'ama' }
    const now = rulesAsMade(correctiveOwners([{ id: 'ama', name: 'Ama' }], 'Josh'), saved)
    expect([now.security, now.rating, now.refund]).toEqual([PLATFORM_OWNER, 'ama', PLATFORM_OWNER])
  })
  it('a kind whose fix nothing can measure always asks its owner', () => {
    expect(KIND_LIST.filter(k => CORRECTIVE_KINDS[k].asks)).toEqual(['chargeback', 'security', 'answer', 'incident'])
  })
})

describe('nothing is opened from memory', () => {
  it('no route opens one but the mark on a saved chat', () => {
    const src = readFileSync(join(root, 'layers/rules/server/utils/correctiveActions.ts'), 'utf8')
    expect(src.match(/openCorrectiveAction\(/g)).toHaveLength(1)
    expect(src.slice(src.indexOf('export async function markWrongAnswer'))).toContain('openCorrectiveAction(')
  })
})
