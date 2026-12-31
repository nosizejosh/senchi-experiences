/** A weather change on a booking paid in shares (#642, D288): each payer's part, and the shares after it */
import { describe, expect, it } from 'vitest'
import { changeParts, sharesAfterChange, splitPaidInFull, withChanges, type SplitPayer, type SplitPayment } from '../../../layers/booking/shared/utils/split'
import { receiptMessage, receiptSms } from '../../../layers/booking/shared/utils/receipt'
import { changeGuestMessage, changePartMessage, whoPaysWords, type ChangeSummary } from '../../../layers/booking/shared/utils/weatherChange'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

const payer = (number: number, sharePesewas: number | null, status = 'due'): SplitPayer => ({ id: `p${number}`, number, status, sharePesewas })
const pay = (id: string, payerId: string, amountPesewas: number, o: Partial<SplitPayment> = {}): SplitPayment => ({ id, payerId, amountPesewas, status: 'success', ...o })
const sum = (l: number[]) => l.reduce((n, x) => n + x, 0)

describe('each payer\'s part of what is more', () => {
  it('by their share, to the pesewa', () => {
    expect(changeParts([payer(1, 50_000), payer(2, 25_000), payer(3, 25_000)], 10_001).map(p => p.payPesewas)).toEqual([5001, 2500, 2500])
  })
  it('only people still paying: a covered or dropped share isn\'t asked', () => {
    expect(changeParts([payer(1, 60_000), payer(2, 10_000, 'covered'), payer(3, null, 'dropped'), payer(4, 30_000)], 9000).map(p => [p.number, p.payPesewas])).toEqual([[1, 6000], [4, 3000]])
  })
  it('a part Paystack can\'t take goes to the organiser; if theirs is too small, to the largest', () => {
    expect(changeParts([payer(1, 50_000), payer(2, 49_000), payer(3, 1000)], 5000).map(p => [p.number, p.payPesewas])).toEqual([[1, 2550], [2, 2450]])
    expect(changeParts([payer(1, 500), payer(2, 99_500)], 5000).map(p => [p.number, p.payPesewas])).toEqual([[2, 5000]])
  })
})

describe('the shares after it', () => {
  const three = [payer(1, 26_300), payer(2, 26_300), payer(3, 26_300)]
  const paid = [pay('a', 'p1', 26_300), pay('b', 'p2', 26_300), pay('c', 'p3', 26_300)]
  it('dearer: whoever paid what is more has that much more share', () => {
    const r = sharesAfterChange(three, [...paid, pay('d', 'p1', 30_000)], [], 108_900, [{ payerId: 'p1', amountPesewas: 30_000 }])
    expect(withChanges(three, r.changes).map(p => p.sharePesewas)).toEqual([56_300, 26_300, 26_300])
    expect(r.backs).toEqual([])
  })
  it('cheaper: every share shrinks, each gets their own back', () => {
    const r = sharesAfterChange(three, paid, [], 30_000, [])
    expect(withChanges(three, r.changes).map(p => p.sharePesewas)).toEqual([10_000, 10_000, 10_000])
    expect(r.backs).toEqual([1, 2, 3].map(n => ({ payerId: `p${n}`, amountPesewas: 16_300 })))
  })
  it('cheaper with only one paid in full: they get theirs back, the others owe less', () => {
    const r = sharesAfterChange([payer(1, 50_000), payer(2, 50_000)], [pay('a', 'p1', 50_000), pay('b', 'p2', 25_000)], [], 80_000, [])
    expect(r.backs).toEqual([{ payerId: 'p1', amountPesewas: 10_000 }])
    expect(r.changes).toEqual([{ id: 'p1', sharePesewas: 40_000 }, { id: 'p2', sharePesewas: 40_000 }])
  })
  it('what is left to pay is never too small to charge: it goes to the organiser', () => {
    const r = sharesAfterChange([payer(1, 50_000), payer(2, 50_000)], [pay('a', 'p1', 25_000), pay('b', 'p2', 25_000)], [], 50_050, [])
    const now = withChanges([payer(1, 50_000), payer(2, 50_000)], r.changes)
    expect(now.map(p => p.sharePesewas)).toEqual([25_050, 25_000])
  })
  it('money already owed back by an earlier change doesn\'t count twice', () => {
    const owed = [{ paymentId: 'a', amountPesewas: 10_000, status: 'pending', weatherChangeId: 'w1' }]
    const r = sharesAfterChange([payer(1, 40_000), payer(2, 40_000)], [pay('a', 'p1', 50_000), pay('b', 'p2', 40_000)], owed, 60_000, [])
    expect(r.backs).toEqual([{ payerId: 'p1', amountPesewas: 10_000 }, { payerId: 'p2', amountPesewas: 10_000 }])
  })
  it('always adds up to the total, gives back only what was paid, and a paid group stays paid (400 random groups)', () => {
    let seed = 642
    const rnd = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed % n }
    for (let k = 0; k < 400; k++) {
      const n = 2 + rnd(7)
      const payers = Array.from({ length: n }, (_, i) => payer(i + 1, 500 + rnd(60_000)))
      const total = sum(payers.map(p => p.sharePesewas!))
      const full = rnd(2) === 0
      const payments = payers.map((p, i) => pay(`x${i}`, p.id, full ? p.sharePesewas! : Math.max(100, rnd(p.sharePesewas! + 1))))
      const less = 1 + rnd(total - 100)
      const r = sharesAfterChange(payers, payments, [], total - less, [])
      const after = withChanges(payers, r.changes)
      expect(sum(after.map(p => p.sharePesewas ?? 0))).toBe(total - less)
      expect(after.every(p => (p.sharePesewas ?? 0) >= 0)).toBe(true)
      for (const b of r.backs) expect(b.amountPesewas).toBeLessThanOrEqual(payments.find(p => p.payerId === b.payerId)!.amountPesewas)
      const owed = r.backs.map(b => ({ paymentId: payments.find(p => p.payerId === b.payerId)!.id, amountPesewas: b.amountPesewas, status: 'pending', weatherChangeId: 'w' }))
      if (full) expect(splitPaidInFull({ totalPesewas: total - less }, after, payments, owed)).toBe(true)
      const more = 100 + rnd(50_000)
      const parts = changeParts(payers, more)
      expect(sum(parts.map(p => p.payPesewas))).toBe(more)
      expect(parts.length === 1 || parts.every(p => p.payPesewas >= 100)).toBe(true)
      const up = sharesAfterChange(payers, payments, [], total + more, parts.map(p => ({ payerId: p.payerId, amountPesewas: p.payPesewas })))
      expect(sum(withChanges(payers, up.changes).map(p => p.sharePesewas!))).toBe(total + more)
    }
  })
})

describe('what people read', () => {
  it('the receipt for a part says it waits for the others, not that the booking is paid', () => {
    const r = { kind: 'payment' as const, brand: BRAND, sellerName: '82Brands', link: 'https://x.test/b', code: 'SNCH-ABC234', tripDate: '2027-03-20', amountPesewas: 10_000, reference: 'SNCH-ABC234-P2-2', at: '2027-03-12', channel: 'mobile_money', paidPesewas: 78_900, refundedPesewas: 0, totalPesewas: 78_900, waitingPart: true }
    expect(receiptMessage(r).text).toContain('your part of a weather change')
    expect(receiptMessage(r).text).not.toContain('Paid so far')
    expect(receiptSms(r)).toContain('goes back in full')
  })
  const change: ChangeSummary = { kind: 'swap', label: 'Island cruise', fromDate: '2027-03-14', fromTime: '14:00', toDate: '2027-03-14', toTime: '14:00', extraNight: false, swapLabel: 'Cooking class' }
  const base = { change, suppliers: ['Senchi Retreat'], payPesewas: 30_000, backPesewas: 0, holdUntil: new Date('2027-03-13T12:00:00Z'), link: 'https://x.test/b', brand: BRAND }
  it('on the choices', () => {
    expect(whoPaysWords({ differencePesewas: 30_000 }, null)).toBe(' · you pay it once they say yes')
    expect(whoPaysWords({ differencePesewas: 30_000 }, 'organiser')).toBe(' · you pay it once they say yes')
    expect(whoPaysWords({ differencePesewas: 30_000, yourPartPesewas: 10_000 }, 'everyone')).toBe(' · each of you pays a part once they say yes; yours is GH₵100')
    expect(whoPaysWords({ differencePesewas: -30_000 }, 'everyone')).toBe(' · back to each of you by your share')
    expect(whoPaysWords({ differencePesewas: -30_000 }, null)).toBe('')
  })
  it('the organiser: their own part, and what happens if one is missing', () => {
    const m = changeGuestMessage({ kind: 'held', ...base, group: { yourPesewas: 10_000, youPaid: false } })
    expect(m.subject).toBe('Held until Sat 13 Mar, 12:00: pay your part, GH₵100')
    expect(m.text).toContain('every part paid goes back in full')
    expect(changeGuestMessage({ kind: 'ended', ...base, group: { yourPesewas: 10_000, youPaid: true }, endedReason: 'unpaid' }).text).not.toContain('Nothing was charged')
    expect(changeGuestMessage({ kind: 'ended', ...base, endedReason: 'unpaid' }).text).toContain('Nothing was charged')
  })
  it('everyone else: theirs, by when, and where', () => {
    const m = changePartMessage({ change, firstName: 'Kofi', payPesewas: 10_000, holdUntil: base.holdUntil, link: 'https://x.test/g/abc', brand: BRAND })
    expect(m.text).toContain('yours is GH₵100, by Sat 13 Mar, 12:00')
    expect(m.sms).toContain('Your part is GH₵100 by Sat 13 Mar, 12:00, or nothing changes. https://x.test/g/abc')
  })
})
