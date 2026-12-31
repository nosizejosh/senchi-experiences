/**
 * The group's payment tracker (#102, D217): everyone sees who has paid;
 * amounts are the organisers' and each payer's own unless shown to all.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { paidCount, payState, trackPayers, type FullPayer } from '../../../layers/groups/shared/utils/groupMoney'

const payers: FullPayer[] = [
  { number: 1, firstName: 'Ama', status: 'due', sharePesewas: 50_000, paidPesewas: 50_000, leftPesewas: 0, nowPesewas: 0, me: false },
  { number: 2, firstName: 'Kwame', status: 'due', sharePesewas: 45_000, paidPesewas: 0, leftPesewas: 45_000, nowPesewas: 45_000, me: true },
  { number: 3, firstName: 'Esi', status: 'due', sharePesewas: 45_000, paidPesewas: 10_000, leftPesewas: 35_000, nowPesewas: 35_000, me: false },
  { number: 4, firstName: 'Yaw', status: 'dropped', sharePesewas: 0, paidPesewas: 0, leftPesewas: 0, nowPesewas: 0, me: false }
]

describe('trackPayers', () => {
  it('hides other payers\' amounts from a member, keeping who has paid', () => {
    const t = trackPayers(payers, { shown: false, deposit: false })
    expect(t.map(p => p.state)).toEqual(['paid', 'owes', 'part', 'dropped'])
    expect(t[0]).toMatchObject({ sharePesewas: null, paidPesewas: null, leftPesewas: null, nowPesewas: null })
    expect(t[1]).toMatchObject({ sharePesewas: 45_000, nowPesewas: 45_000 })
    expect(t[2]!.sharePesewas).toBeNull()
  })
  it('shows every amount to organisers, or to all when shown', () => {
    const t = trackPayers(payers, { shown: true, deposit: false, reminded: new Map([[3, new Date('2027-01-01T10:00:00Z')]]), unreachable: new Set([2]) })
    expect(t.map(p => p.unreachable)).toEqual([false, true, false, false])
    expect(t.map(p => p.sharePesewas)).toEqual([50_000, 45_000, 45_000, 0])
    expect(t[2]!.remindedAt).toBe('2027-01-01T10:00:00.000Z')
    expect(t[1]!.remindedAt).toBeNull()
  })
})

describe('payState and paidCount', () => {
  it('counts a deposit part paid as paid while the deposit is collected', () => {
    expect(payState({ status: 'due', paidPesewas: 13_500, leftPesewas: 31_500, nowPesewas: 0 }, true)).toBe('deposit_paid')
    expect(payState({ status: 'due', paidPesewas: 13_500, leftPesewas: 31_500, nowPesewas: 0 }, false)).toBe('part')
    expect(payState({ status: 'covered', paidPesewas: 0, leftPesewas: 0, nowPesewas: 0 }, false)).toBe('covered')
  })
  it('leaves people covered or dropped out of the count', () => {
    expect(paidCount(trackPayers(payers, { shown: false, deposit: false }), false)).toEqual({ paid: 1, of: 3 })
  })
})

describe('what an organiser is told of reminders (#929)', () => {
  // WhatsApp carries them where it is on, and a text or an email where it isn't: no line may name one of them
  it.each(['layers/groups/app/components/GroupMoney.vue', 'layers/booking/server/utils/splitReminders.ts'])('%s says a message, whichever way it goes', (file) => {
    const said = readFileSync(join(__dirname, '../../..', file), 'utf8').split('\n').filter(l => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n')
    expect(said).toMatch(/gets a message|by message or email/)
    expect(said).not.toMatch(/gets a text|[Tt]exts go|be texted|way to text|until WhatsApp/)
  })
})

describe('an organiser whose place is free (#1100)', () => {
  const p = (number: number, leftPesewas: number, free = false) => ({ number, firstName: 'A', status: 'due', sharePesewas: free ? 0 : 100, paidPesewas: 100 - leftPesewas, leftPesewas, nowPesewas: leftPesewas, me: false, free })
  it('reads as free with the amounts hidden, and isn\'t counted among those who pay', () => {
    const seen = trackPayers([p(1, 0, true), p(2, 0), p(3, 100)], { shown: false, deposit: false })
    expect(seen.map(x => x.state)).toEqual(['free', 'paid', 'owes'])
    expect(paidCount(seen, false)).toEqual({ paid: 1, of: 2 })
  })
})
