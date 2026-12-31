/**
 * How a sent pack is checked (#1106, D267, D456): 82Brands' own, in System →
 * Packs to check. The four safety lines of the test always count: they are
 * code (`CHECKLIST` in verify.ts), not a choice here.
 */
import type { RuleField, RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface VerifyRules {
  [k: string]: number | string
  /** Days a pack may wait for its call before it is late */
  callDays: number
  /** Days it may wait for its test after the call */
  testDays: number
  /** Started this long after the time agreed is still on time */
  lateMinutes: number
  /** call | test: the check that earns the scout's fee */
  feeAt: string
  /** must | noted, each: whether a no sends the pack back */
  ontime: string
  lasted: string
  included: string
  price: string
  meeting: string
  toilet: string
  send: string
}

const line = (key: string, label: string): RuleField => ({ key, kind: 'choice', label, options: [{ value: 'must', label: 'A no sends the pack back' }, { value: 'noted', label: 'A no is written down only' }] })

export const VERIFY_RULES: RuleGroup<VerifyRules> = {
  key: 'pack-checks',
  title: 'Checking a pack',
  intro: 'How long a pack may wait, what the test in person must pass, and when a scout has earned the fee. The safety lines always count: life jackets, the equipment, the safety talk, and the papers.',
  applies: 'Applies to calls and tests written down from now on. Ones already done stay.',
  fields: [
    { key: 'callDays', kind: 'number', label: 'A pack waits for its call, at most', help: 'After this it is marked late.', unit: 'days', min: 1, max: 30 },
    { key: 'testDays', kind: 'number', label: 'It waits for its test after the call, at most', unit: 'days', min: 1, max: 90 },
    { key: 'lateMinutes', kind: 'number', label: 'It started on time if no later than', help: 'After the time agreed.', unit: 'minutes', min: 0, max: 120 },
    { key: 'feeAt', kind: 'choice', label: 'A scout has earned the fee', options: [{ value: 'call', label: 'When the call passes' }, { value: 'test', label: 'When the test passes too' }] },
    line('ontime', 'It started on time'),
    line('lasted', 'It lasted as long as they said'),
    line('included', 'We got everything that was promised'),
    line('price', 'The price was the one in the pack'),
    line('meeting', 'The meeting place was easy to find'),
    line('toilet', 'There was a clean toilet'),
    line('send', 'I\'d send a guest here')
  ],
  defaults: { callDays: 2, testDays: 14, lateMinutes: 15, feeAt: 'call', ontime: 'noted', lasted: 'noted', included: 'must', price: 'must', meeting: 'noted', toilet: 'noted', send: 'must' }
}
