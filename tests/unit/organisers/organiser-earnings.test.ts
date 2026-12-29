import { describe, expect, it } from 'vitest'
import { dueMonday, earningsView, type EarningRow } from '../../../layers/organisers/shared/utils/organiserEarnings'

const row = (o: Partial<EarningRow>): EarningRow => ({ code: 'SNCH-AAAAAA', title: 'Lake day', byPage: false, date: '2027-03-13', lastDay: '2027-03-13', amountPesewas: null, partRefunded: false, payout: null, paidOn: null, ...o })

describe('what an organiser is told of their share (#992, D429)', () => {
  it('is due the first Monday once the trip\'s month has ended', () => {
    expect(dueMonday('2027-03-13', '2027-03-20')).toBe('2027-04-05')
    // A month that starts on a Monday is paid that day; December ends in the next year
    expect(dueMonday('2027-02-10', '2027-02-11')).toBe('2027-03-01')
    expect(dueMonday('2026-12-31', '2027-01-01')).toBe('2027-01-04')
    // That Monday has gone by: the next one, today when today is one
    expect(dueMonday('2027-03-13', '2027-04-07')).toBe('2027-04-12')
    expect(dueMonday('2027-03-13', '2027-04-12')).toBe('2027-04-12')
  })

  it('adds up the next payment alone, and counts what is to come and paid', () => {
    const v = earningsView([
      row({ code: 'A', amountPesewas: 38_000 }), row({ code: 'B', date: '2027-03-20', lastDay: '2027-03-20', amountPesewas: 8_400, partRefunded: true }),
      row({ code: 'C', date: '2027-04-02', lastDay: '2027-04-02', amountPesewas: 9_900 }),
      row({ code: 'D', date: '2027-05-01', lastDay: '2027-05-01' }), row({ code: 'E', date: '2027-02-14', lastDay: '2027-02-14', amountPesewas: 31_000, payout: { status: 'paid', paidOn: '2027-03-01' } })
    ], '2027-04-04', 5_000)
    expect(v.next).toEqual({ amountPesewas: 46_400, on: '2027-04-05', waits: false })
    expect([v.toCome, v.paidPesewas, v.months]).toEqual([1, 31_000, ['2027-04', '2027-03', '2027-02']])
    expect(v.trips.map(t => `${t.code}:${t.state}:${t.dueOn ?? t.paidOn ?? ''}`)).toEqual(['D:to_come:', 'C:due:2027-05-03', 'B:due:2027-04-05', 'A:due:2027-04-05', 'E:paid:2027-03-01'])
  })

  it('says it waits under the smallest payment, never once it is on the list', () => {
    expect(earningsView([row({ amountPesewas: 3_000 })], '2027-04-01', 5_000).next).toEqual({ amountPesewas: 3_000, on: null, waits: true })
    expect(earningsView([row({ amountPesewas: 3_000, payout: { status: 'owed', paidOn: null } })], '2027-04-06', 5_000).next).toEqual({ amountPesewas: 3_000, on: null, waits: false })
  })

  it('too little one month goes with the next once they reach it, and no line names a day before that', () => {
    const rows = [row({ code: 'A', lastDay: '2027-02-20', amountPesewas: 2_000 }), row({ code: 'B', amountPesewas: 4_000 }), row({ code: 'C', lastDay: '2027-04-02', amountPesewas: 1_000 })]
    const v = earningsView(rows, '2027-03-29', 5_000)
    expect(v.next).toEqual({ amountPesewas: 6_000, on: '2027-04-05', waits: false })
    expect(Object.fromEntries(v.trips.map(t => [t.code, t.dueOn]))).toEqual({ A: '2027-04-05', B: '2027-04-05', C: null })
    // Paused, nothing is too little
    expect(earningsView(rows, '2027-03-29', 0).next).toEqual({ amountPesewas: 2_000, on: '2027-03-29', waits: false })
  })

  it('a transfer that failed or came back is still owed, and nothing earned is nothing owed', () => {
    expect(earningsView([row({ amountPesewas: 9_000, payout: { status: 'failed', paidOn: null } })], '2027-04-06', 0).trips[0]!.state).toBe('on_list')
    const none = earningsView([row({ amountPesewas: 0 })], '2027-04-06', 0)
    expect([none.next, none.months]).toEqual([null, []])
  })

  it('a trip that is over waits to be worked out', () => {
    expect(earningsView([row({})], '2027-03-14', 0).trips[0]!.state).toBe('working')
    expect(earningsView([row({})], '2027-03-13', 0).trips[0]!.state).toBe('to_come')
  })
})
