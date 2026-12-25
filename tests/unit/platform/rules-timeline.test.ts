import { describe, expect, it } from 'vitest'
import { rulesAtFrom, rulesSince, type RuleGroup } from '../../../layers/shared/shared/utils/ruleSettings'

const G: RuleGroup<{ pct: number, by: string }> = { key: 'x', title: 'X', intro: '', hostOwned: true, defaults: { pct: 0, by: 'a' }, fields: [{ key: 'pct', kind: 'number', label: 'P', unit: 'percent', min: 0, max: 30 }, { key: 'by', kind: 'choice', label: 'B', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }] }
const d = (n: number) => new Date(Date.UTC(2027, 0, n))
const v = (pct: number) => ({ pct, by: 'a' })
const change = (n: number, before: unknown, after: unknown) => ({ at: d(n), before, after })

describe('a host\'s rules at a moment (#730)', () => {
  it('the defaults before anyone set any, then the platform\'s, then its own', () => {
    const at = rulesAtFrom(G, { platform: [change(5, null, v(3))], host: [change(10, v(3), v(8))], platformNow: v(3), hostNow: v(8) })
    expect([4, 5, 9, 10, 20].map(n => at(d(n)).pct)).toEqual([0, 3, 3, 8, 8])
  })
  it('a platform change while the host follows it applies from its own day, not from the host\'s first', () => {
    const at = rulesAtFrom(G, { platform: [change(2, null, v(1)), change(6, v(1), v(4))], host: [change(10, v(4), v(9))], platformNow: v(4), hostNow: v(9) })
    expect([1, 3, 7, 11].map(n => at(d(n)).pct)).toEqual([0, 1, 4, 9])
  })
  it('back on the platform\'s after its own was cleared, and following its later changes', () => {
    const at = rulesAtFrom(G, { platform: [change(2, null, v(1)), change(12, v(1), v(5))], host: [change(4, v(1), v(9)), change(8, v(9), { ...v(1), cleared: true })], platformNow: v(5), hostNow: null })
    expect([3, 5, 9, 13].map(n => at(d(n)).pct)).toEqual([1, 9, 1, 5])
  })
  it('a value stored with no history counts from the start', () => {
    expect(rulesAtFrom(G, { platform: [], host: [], platformNow: v(2), hostNow: null })(d(1)).pct).toBe(2)
  })
})

describe('since when a rule has been on, without a break (#730)', () => {
  const on = (r: { by: string }) => r.by === 'b'
  const b = (by: string) => ({ pct: 0, by })
  const since = (platform: ReturnType<typeof change>[], host: ReturnType<typeof change>[], now = d(28)) => rulesSince(rulesAtFrom(G, { platform, host, platformNow: null, hostNow: null }), [...platform, ...host].map(c => c.at), on, now)
  it('the day it was switched on, whoever changed something else since', () => {
    expect(since([change(5, null, b('b')), change(9, b('b'), { pct: 3, by: 'b' })], [])).toEqual(d(5))
    expect(since([change(5, null, b('b'))], [change(12, b('b'), { pct: 9, by: 'b' })])).toEqual(d(5))
  })
  it('off in between starts it again, and off now is never', () => {
    expect(since([change(5, null, b('b'))], [change(8, b('b'), b('a')), change(14, b('a'), b('b'))])).toEqual(d(14))
    expect(since([change(5, null, b('b')), change(8, b('b'), b('a'))], [])).toBeNull()
    expect(since([], [])).toBeNull()
  })
})
