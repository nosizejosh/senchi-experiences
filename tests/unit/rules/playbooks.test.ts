import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { businessRule, limitsToUse, RULE_LEVELS } from '../../../layers/rules/shared/utils/rulebook'
import { judge, newlyCrossed, type Part } from '../../../layers/rules/server/playbooks/judge'
import { ACTION_KEYS, DOOR_WORDS, playbook, PLAYBOOK_RULES, playbookProblems, PLAYBOOKS, runLevel, type Door, type Playbook } from '../../../layers/rules/server/playbooks/registry'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { activityFacts } from '../../../layers/activity/shared/utils/activity'
import { RUN_STATUSES } from '../../../server/database/schema/rules'

/** The playbooks (#1089, D449): data, a pure judge, and the level a run goes at */
const DAY = '2027-05-03'
const P1 = 'partner:01a22222-2222-7222-8222-222222222222'
const C1 = '01a33333-3333-7333-8333-333333333333'
const part = (p: Partial<Part>): Part => ({ measure: 'refund_share_60d', day: DAY, part: '', value: 0, unit: 'bp', why: null, ...p })
const limits = (rule: string) => limitsToUse(businessRule(rule)!, null)
const states = (p: Playbook, parts: Part[], open?: string[], l = limits(p.rule)) => Object.fromEntries(judge(p, parts, l, open).map(v => [v.subject, v.state]))

describe('a playbook is data', () => {
  it('each names a rule, one of its levels, its own measure and limits, and an action on the list', () => {
    expect(PLAYBOOKS.flatMap(playbookProblems)).toEqual([])
    expect(new Set(PLAYBOOKS.map(p => p.id)).size).toBe(PLAYBOOKS.length)
  })
  it('says what is wrong with one', () => {
    const p = playbook('refunds-pause')!
    expect(playbookProblems({ ...p, rule: `R${90 + 9}` })).toEqual([`refunds-pause: no rule R${90 + 9}`])
    expect(playbookProblems({ ...p, breach: 'pauseLevel' })).toEqual(['refunds-pause: R5 has no level pauseLevel'])
    expect(playbookProblems({ ...p, action: 'refund_everyone' as never })).toEqual(['refunds-pause: refund_everyone isn\'t on the list of actions'])
    expect(playbookProblems({ ...p, when: [{ ...p.when[0]!, over: 'days' }] })).toEqual(['refunds-pause: R5 has no limit days'])
    expect(playbookProblems({ ...p, when: [{ ...p.when[0]!, measure: 'cash_reserve' }] })).toEqual(['refunds-pause: cash_reserve isn\'t R5\'s measure'])
  })
  it('the ones there are: R5 and R18 pause, R6 blocks credit, R2, R3 and R31 put up a banner, R26 and R27 chase and call, R27 tells a host its ride has no car, R8 pauses ads, R11 writes to guests who agreed to offers', () => {
    expect(PLAYBOOKS.map(p => `${p.rule} ${p.action}`).sort()).toEqual([
      'R11 send_come_back', 'R11 send_come_back', 'R11 send_come_back', 'R18 pause_instant_booking', 'R2 raise_flag', 'R26 call_duty_partner', 'R26 chase_partner', 'R27 call_duty_driver', 'R27 chase_driver', 'R27 chase_driver', 'R27 tell_host_car', 'R28 call_duty_incident', 'R3 raise_flag', 'R31 raise_flag', 'R5 pause_instant_booking', 'R6 block_credit', 'R8 pause_ad_set'])
  })
  it('one held to a time of day counts from that minute, and names a time its rule has (#1112)', () => {
    const [chase, call] = [playbook('stops-chase')!, playbook('stops-call')!]
    const waiting = [part({ measure: 'stops_confirmed_by', part: '', value: 1, unit: 'count' }), part({ measure: 'stops_confirmed_by', part: `stop:${C1}`, value: 1, unit: 'count' })]
    const at = (p: Playbook, minute: number, parts = waiting, open: string[] = []) => judge(p, parts, limits('R26'), open, minute).map(v => `${v.subject} ${v.state}`)
    expect(at(chase, 18 * 60 - 1)).toEqual([])
    expect(at(chase, 18 * 60)).toEqual([`stop:${C1} crossed`])
    expect([at(call, 20 * 60 - 1), at(call, 20 * 60)]).toEqual([[], [`stop:${C1} crossed`]])
    // Answered: gone from the measure, so its run is over
    expect(at(chase, 18 * 60 + 30, [part({ measure: 'stops_confirmed_by', part: '', value: 0, unit: 'count' })], [`stop:${C1}`])).toEqual([`stop:${C1} clear`])
    expect(playbookProblems({ ...chase, when: [{ ...chase.when[0]!, at: 'noon' }] })).toEqual(['stops-chase: R26 has no time noon'])
  })
  it('a pick-up is looked at on the morning, an early one the evening before, and both are the same stop', () => {
    const p = playbook('drivers-chase')!
    const on = (which: string, minute: number) => judge(p, [part({ measure: 'driver_details_by', part: '', value: 0, unit: 'count' }), part({ measure: 'driver_details_by', part: `${which}:${C1}`, value: 1, unit: 'count' })], limits('R27'), [], minute).map(v => `${v.subject} ${v.state}`)
    expect([on('stop', 449), on('stop', 450)]).toEqual([[], [`stop:${C1} crossed`]])
    expect([on('early', 1079), on('early', 1080)]).toEqual([[], [`stop:${C1} crossed`]])
  })
  it('midnight ends nothing: on its own day a stop counts at any minute, and an open run before its hour waits (#1112)', () => {
    const total = part({ measure: 'stops_confirmed_by', part: '', value: 0, unit: 'count' })
    const at = (which: string, minute: number, open: string[]) => judge(playbook('stops-chase')!, [total, part({ measure: 'stops_confirmed_by', part: `${which}:${C1}`, value: 1, unit: 'count' })], limits('R26'), open, minute).map(v => `${v.subject} ${v.state}`)
    expect(at('late', 52, [])).toEqual([`stop:${C1} crossed`])
    expect(at('stop', 52, [`stop:${C1}`])).toEqual([`stop:${C1} unknown`])
    expect(at('stop', 52, [])).toEqual([])
  })
  it('the runner has no branch for a playbook, a rule or an action', () => {
    const run = readFileSync(join(__dirname, '../../../layers/rules/server/playbooks/run.ts'), 'utf8')
    for (const p of PLAYBOOKS) expect(run).not.toContain(`'${p.id}'`)
    expect(run).not.toMatch(/'R\d+'/)
    // A banner is read by its action, in one place
    expect(run.match(new RegExp(`'(${ACTION_KEYS.join('|')})'`, 'g'))).toEqual(['\'raise_flag\''])
  })
  it('each has a switch, all off to start (Josh, 28 Dec 2026), and starts at level 1', () => {
    expect(PLAYBOOK_RULES.fields.map(f => f.key)).toEqual(PLAYBOOKS.map(p => p.id))
    expect(Object.values(PLAYBOOK_RULES.defaults)).toEqual(PLAYBOOKS.map(() => 'off'))
    expect(checkRules(PLAYBOOK_RULES, PLAYBOOK_RULES.defaults)).toEqual({ settings: PLAYBOOK_RULES.defaults })
    for (const p of PLAYBOOKS) expect(limits(p.rule)[p.breach], p.id).toBe(1)
  })
})

describe('the level a run goes at', () => {
  it('is the rule\'s own, and 3 alone behind a one-way door, whatever the rule says', () => {
    expect(([0, 1, 2, 3] as const).map(l => runLevel(l, null))).toEqual([0, 1, 2, 3])
    for (const door of Object.keys(DOOR_WORDS) as Door[]) expect(([0, 1, 2, 3] as const).map(l => runLevel(l, door)), door).toEqual([0, 3, 3, 3])
    expect(Object.keys(RULE_LEVELS)).toEqual(['0', '1', '2', '3'])
  })
})

describe('the judge', () => {
  const r5 = playbook('refunds-pause')!
  it('a partner over its limit, not one at it, nor the overall share', () => {
    const at = 500
    expect(states(r5, [part({ value: 9000 }), part({ part: P1, value: at + 1 }), part({ part: 'partner:b', value: at })])).toEqual({ [P1]: 'crossed', 'partner:b': 'clear' })
    const [v] = judge(r5, [part({ part: P1, value: 725 })], limits('R5'))
    expect(v!.crossed[0]).toMatchObject({ value: 725, limit: 500, says: 'Guests got back 7.3% of what they paid for {name}\'s stops, over 60 days. The most is 5.0%.' })
  })
  it('follows the rule\'s limit, not a number of its own', () => {
    expect(states(r5, [part({ part: P1, value: 725 })], [], { ...limits('R5'), partnerPercent: 8 })).toEqual({ [P1]: 'clear' })
  })
  it('what nobody can work out neither starts a run nor ends one; more back than came in is over any limit', () => {
    expect(states(r5, [part({ part: P1, value: null, why: 'needs_costs' })], [P1])).toEqual({ [P1]: 'unknown' })
    expect(states(r5, [part({ part: P1, value: null, why: 'refunds_over_sales' })])).toEqual({ [P1]: 'crossed' })
    expect(states(r5, [part({ part: P1, value: null, why: 'no_sales' })], [P1])).toEqual({ [P1]: 'clear' })
  })
  it('one gone from the measure is clear; a measure never worked out is unknown', () => {
    expect(states(r5, [part({ value: 100 })], [P1])).toEqual({ [P1]: 'clear' })
    expect(states(r5, [], [P1])).toEqual({ [P1]: 'unknown' })
  })
  it('a company over two limits is one breach with both reasons, whatever the measure calls it', () => {
    const r6 = playbook('overdue-credit')!
    const of = (days: number, used: number | null, why: string | null = null) => [part({ measure: 'company_overdue', part: `company:${C1}`, unit: 'days', value: days }), part({ measure: 'company_overdue', part: `used:${C1}`, value: used, why })]
    const both = judge(r6, of(15, 12_000), limits('R6'))
    expect(both.map(v => [v.subject, v.state, v.crossed.length])).toEqual([[`company:${C1}`, 'crossed', 2]])
    expect(both[0]!.crossed[0]!.says).toBe('{name} is 15 days past its due day. The most is 14 days.')
    expect(states(r6, of(14, 10_000))).toEqual({ [`company:${C1}`]: 'clear' })
    // Its credit is off and it still owes: that isn't back inside the limit
    expect(states(r6, of(0, null, 'no_limit'), [`company:${C1}`])).toEqual({ [`company:${C1}`]: 'unknown' })
  })
  it('a line crossed later is news; the same one again isn\'t', () => {
    const p = playbook('stop-rule')!
    const kept = part({ measure: 'stop_rules', day: '2027-10-01', part: 'quarter_kept', value: 1500 })
    const [first] = judge(p, [kept], limits('R31'))
    const [then] = judge(p, [{ ...kept, value: 1400 }, part({ measure: 'stop_rules', day: '2027-10-01', part: 'bookings', unit: 'count', value: 3 })], limits('R31'))
    expect(newlyCrossed(first!.crossed, first!.crossed)).toEqual([])
    expect(newlyCrossed(first!.crossed, then!.crossed).map(c => c.part)).toEqual(['bookings'])
  })
  it('R18 is under a least', () => {
    expect(states(playbook('answers-pause')!, [part({ measure: 'partner_answers', part: P1, value: 8999 }), part({ measure: 'partner_answers', part: 'partner:b', value: 9000 })])).toEqual({ [P1]: 'crossed', 'partner:b': 'clear' })
  })
  it('R2 has no limit before 2028, one for 2028 and another after', () => {
    const p = playbook('fixed-costs-freeze')!
    const on = (day: string, value: number) => states(p, [part({ measure: 'fixed_cost_share_quarter', day, value })], [''])['']
    expect([on('2027-12-31', 30_000), on('2028-01-01', 7001), on('2028-12-31', 7000), on('2029-01-01', 5501)]).toEqual(['clear', 'crossed', 'clear', 'crossed'])
  })
  it('R31 waits for its dates; a quarter under the line counts on any day', () => {
    const p = playbook('stop-rule')!
    const on = (day: string, more: Partial<Part>) => states(p, [part({ measure: 'stop_rules', day, unit: 'count', ...more })], [''])['']
    expect([on('2027-09-29', { part: 'bookings', value: 3 }), on('2027-09-30', { part: 'bookings', value: 39 }), on('2027-09-30', { part: 'bookings', value: 40 })]).toEqual(['clear', 'crossed', 'clear'])
    expect([on('2028-06-30', { part: 'months_above_break_even', value: 0 }), on('2028-06-30', { part: 'months_above_break_even', value: 1 })]).toEqual(['crossed', 'clear'])
    expect(on('2027-01-02', { part: 'quarter_kept', unit: 'bp', value: 1799 })).toBe('crossed')
    expect(on('2027-01-02', { part: 'reserve', unit: 'hundredths', value: null, why: 'needs_cash' })).toBe('unknown')
  })
})

describe('what the event log keeps of a run', () => {
  it('the rule, the playbook, the measure and its value, each a fact it may hold', () => {
    const facts = { rule: 'r5', playbook: 'refunds-pause', level: 1, measure: 'refund_share_60d', value: 12_345_678, limit: 500, date: DAY, partner: P1.split(':')[1] }
    expect(activityFacts(facts)).toEqual({ facts, left: [] })
    for (const status of RUN_STATUSES) expect(activityFacts({ status }).left, status).toEqual([])
  })
})
