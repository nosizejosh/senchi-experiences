import { describe, expect, it } from 'vitest'
import { cannotApprove, sealOf, type Shown } from '../../../layers/rules/server/approvals/seal'
import { APPROVAL_RULES } from '../../../layers/rules/server/approvals/settings'
import { DOOR_WORDS, type Door } from '../../../layers/rules/server/playbooks/registry'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { activityFacts, activitySubject } from '../../../layers/activity/shared/utils/activity'
import { APPROVAL_STATUSES } from '../../../server/database/schema/rules'

/** The approvals (#1090, D451): the seal, who may say yes, how long it waits. What they do is scripts/approvals-check.mjs */
const refund: Shown = { kind: 'refund', input: { reference: 'SNCH-7KQ2MD-1', amountPesewas: 5000 }, title: 'Refund GH₵50', will: 'GH₵50 goes back.', now: { left: 40_000, booking: 'paid' } }

describe('the seal over what was shown', () => {
  it('is the same for the same thing, in whatever order Postgres gives its keys back', () => {
    expect(sealOf({ ...refund, input: { amountPesewas: 5000, reference: 'SNCH-7KQ2MD-1' }, now: { booking: 'paid', left: 40_000 } })).toBe(sealOf(refund))
    expect(sealOf(refund)).toMatch(/^[0-9a-f]{64}$/)
  })
  it('breaks when any of it changes: the kind, the amount, the words, or what they stand on', () => {
    const others: Shown[] = [{ ...refund, kind: 'other' }, { ...refund, input: { ...refund.input as object, amountPesewas: 5001 } }, { ...refund, title: 'Refund GH₵51' }, { ...refund, will: 'GH₵51 goes back.' }, { ...refund, now: { left: 39_999, booking: 'paid' } }]
    expect(new Set([refund, ...others].map(sealOf)).size).toBe(6)
  })
})

describe('who may say yes', () => {
  const ask = (door: Door | null, requestedBy: string | null, editedBy: string | null = null) => cannotApprove({ door, requestedBy, editedBy }, 'ama')
  it('nobody approves the money they asked for, changed by somebody else or not', () => {
    expect(ask('money', 'ama')).toMatch(/somebody else/)
    expect(ask('money', 'ama', 'kofi')).toMatch(/somebody else/)
  })
  it('somebody else may, as may anyone what a rule asked for; one who only made it less didn\'t ask for it', () => {
    expect([ask('money', 'kofi'), ask('money', null), ask('money', 'kofi', 'ama')]).toEqual([null, null, null])
  })
  it('what isn\'t money can be approved by whoever asked', () => {
    for (const door of [null, ...Object.keys(DOOR_WORDS).filter(d => d !== 'money')] as Array<Door | null>) expect(ask(door, 'ama'), String(door)).toBeNull()
  })
})

describe('how long it waits', () => {
  it('is a setting, 72 hours and 48 for money, never for ever', () => {
    expect(APPROVAL_RULES.defaults).toEqual({ hours: 72, moneyHours: 48 })
    expect(checkRules(APPROVAL_RULES, { hours: 721, moneyHours: 48 })).toHaveProperty('error')
    expect(checkRules(APPROVAL_RULES, { hours: 0, moneyHours: 48 })).toHaveProperty('error')
  })
})

describe('what the event log keeps of one', () => {
  it('its kind, its rule\'s task, how often it was shown, and an amount', () => {
    const facts = { tool: 'pause_instant_booking', item: '01a22222-2222-7222-8222-222222222222', version: 2, amountPesewas: 5000 }
    expect(activityFacts(facts)).toEqual({ facts, left: [] })
    for (const status of APPROVAL_STATUSES) expect(activityFacts({ status }).left, status).toEqual([])
    expect(activitySubject('approval', facts.item).id).toBe(facts.item)
  })
})
