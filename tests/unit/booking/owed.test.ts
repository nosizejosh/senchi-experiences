import { describe, expect, it } from 'vitest'
import { whatIsLeft, type OwedBooking, type OwedMoney } from '../../../layers/booking/shared/utils/owed'
import { sharesAfterMove } from '../../../layers/booking/shared/utils/split'
import { nextCharge, notGivenBack, paidForTrip, priceOffFrom, takeOffPrice, type PaymentRow, type RefundRow } from '../../../layers/booking/shared/utils/payments'

const pay = (id: string, amountPesewas: number, o: Partial<PaymentRow> = {}): PaymentRow => ({ id, payerId: 'p1', amountPesewas, status: 'success', ...o })
const back = (paymentId: string, amountPesewas: number, o: Partial<RefundRow> = {}): RefundRow => ({ paymentId, amountPesewas, status: 'processed', reason: 'admin', ...o })
const trip = (o: Partial<OwedBooking> = {}) => ({ status: 'confirmed', totalPesewas: 52_600, depositPesewas: 26_300, inStayPesewas: 0, split: null, onCreditAt: null, cancelChargePesewas: null, ...o })
const left = (b: OwedBooking, m: OwedMoney) => whatIsLeft(b, m).leftPesewas
const charged = (b: ReturnType<typeof trip>, m: OwedMoney) => nextCharge(b, { id: 'p1', number: 1, sharePesewas: null }, m.payments, m.refunds, m.changesBackPesewas)?.amountPesewas ?? 0

describe('what is left to pay is one sum (#918, D391)', () => {
  it('a goodwill given back is not asked for again: GH₵526, GH₵263 paid, GH₵50 back leaves GH₵263', () => {
    const m = { payments: [pay('a', 26_300)], refunds: [back('a', 5_000)] }
    expect(whatIsLeft(trip(), m)).toEqual({ towardPesewas: 26_300, leftPesewas: 26_300 })
  })

  it('paid, then a goodwill: nothing left, paid or completed', () => {
    const m = { payments: [pay('a', 52_600)], refunds: [back('a', 5_000)] }
    expect(left(trip({ status: 'paid' }), m)).toBe(0)
    expect(left(trip({ status: 'completed' }), m)).toBe(0)
  })

  it('a completed trip whose balance never came still owes it', () => {
    expect(left(trip({ status: 'completed' }), { payments: [pay('a', 26_300)], refunds: [] })).toBe(26_300)
  })

  it('an in-stay order that came off hides nothing the trip owes, its refund sent or not (#793)', () => {
    const payments = [pay('a', 52_600), pay('o', 20_000, { stayOrderId: 'x' })]
    for (const refunds of [[], [back('o', 20_000, { status: 'pending' })], [back('o', 20_000)]]) expect(whatIsLeft(trip({ totalPesewas: 60_000 }), { payments, refunds })).toEqual({ towardPesewas: 52_600, leftPesewas: 7_400 })
    expect(whatIsLeft(trip({ status: 'paid', totalPesewas: 72_600, inStayPesewas: 20_000 }), { payments, refunds: [] })).toEqual({ towardPesewas: 72_600, leftPesewas: 0 })
  })

  it('what a cheaper weather change gave back came off the price, so a later rise is owed in full', () => {
    // GH₵526 paid, GH₵100 cheaper and sent back, then moved to a day at GH₵500: GH₵426 is in
    const m = { payments: [pay('a', 52_600)], refunds: [back('a', 10_000)], changesBackPesewas: 10_000 }
    expect(left(trip({ totalPesewas: 42_600 }), m)).toBe(0)
    expect(left(trip({ totalPesewas: 50_000 }), m)).toBe(7_400)
    expect(charged(trip({ totalPesewas: 50_000 }), m)).toBe(7_400)
  })

  it('money that was never the booking\'s counts for nothing', () => {
    const m = { payments: [pay('a', 26_300), pay('late', 10_000), pay('held', 8_000, { refundHeldAt: '2027-01-01' })], refunds: [back('late', 10_000, { reason: 'late_payment', status: 'pending' })] }
    expect(left(trip(), m)).toBe(26_300)
  })

  it('is what checkout charges for the balance, whatever was paid and given back', () => {
    for (const refunds of [[], [back('a', 5_000)], [back('a', 26_300)], [back('b', 10_000, { reason: 'overpaid' })]]) {
      for (const total of [52_600, 45_000, 30_000]) {
        const m = { payments: [pay('a', 26_300), pay('b', 10_000)], refunds }
        expect(left(trip({ totalPesewas: total }), m), `${total} ${JSON.stringify(refunds)}`).toBe(charged(trip({ totalPesewas: total }), m))
      }
    }
  })

  it('in shares: each payer up to theirs, a goodwill to one of them not asked for again', () => {
    const payers = [{ id: 'p1', number: 1, status: 'due', sharePesewas: 30_000 }, { id: 'p2', number: 2, status: 'due', sharePesewas: 22_600 }]
    const m = { payers, payments: [pay('a', 30_000), pay('b', 10_000, { payerId: 'p2' })], refunds: [back('a', 5_000)] }
    expect(whatIsLeft(trip({ split: 'equal' }), m)).toEqual({ towardPesewas: 40_000, leftPesewas: 12_600 })
    // Someone paying twice never stands in for someone who hasn't
    expect(left(trip({ split: 'equal' }), { ...m, payments: [...m.payments, pay('c', 12_600)] })).toBe(12_600)
  })

  it('on a company\'s credit every refund is owed again (D342), and a cancelled one owes its charge', () => {
    const m = { payments: [pay('a', 52_600)], refunds: [back('a', 5_000)], receivedPesewas: 47_600 }
    expect(left(trip({ onCreditAt: '2027-01-01', status: 'confirmed' }), m)).toBe(5_000)
    expect(left(trip({ onCreditAt: '2027-01-01', status: 'cancelled', cancelChargePesewas: 50_000 }), m)).toBe(2_400)
    expect(left(trip({ onCreditAt: '2027-01-01', status: 'cancelled' }), m)).toBe(0)
  })

  it('nothing is left on a booking that ended, and a request with no price says neither', () => {
    expect(left(trip({ status: 'cancelled' }), { payments: [pay('a', 26_300)], refunds: [] })).toBe(0)
    expect(left(trip({ totalPesewas: null, status: 'requested' }), { payments: [], refunds: [] })).toBeNull()
  })
})

describe('a refund made by hand for a cheaper day (#1062, D395)', () => {
  const made = (paymentId: string, amountPesewas: number, priceOffPesewas: number | null, o: Partial<RefundRow> = {}) => ({ ...back(paymentId, amountPesewas, { priceOffPesewas, priceOffFromPesewas: priceOffPesewas == null ? null : 52_600, ...o }), id: `r${amountPesewas}` })

  it('asks for nothing until the booking moves, then for the rise if it later costs more; a goodwill never', () => {
    const paid = [pay('a', 52_600)]
    // GH₵50 back, still at GH₵526
    expect(left(trip(), { payments: paid, refunds: [made('a', 5_000, 0)] })).toBe(0)
    expect(takeOffPrice([made('a', 5_000, 0)], 52_600, 47_600)).toEqual([{ id: 'r5000', paymentId: 'a', priceOffPesewas: 5_000, tookPesewas: 5_000 }])
    const m = { payments: paid, refunds: [made('a', 5_000, 5_000)] }
    expect(left(trip({ totalPesewas: 47_600 }), m)).toBe(0)
    expect(left(trip({ totalPesewas: 52_600 }), m)).toBe(5_000)
    expect(charged(trip({ totalPesewas: 52_600 }), m)).toBe(5_000)
    expect(left(trip({ totalPesewas: 52_600 }), { payments: paid, refunds: [made('a', 5_000, null)] })).toBe(0)
  })

  it('on a deposit: the guest pays what the new day costs, and no more than before', () => {
    // GH₵263 paid of GH₵526, GH₵50 back, then GH₵476: GH₵213 is in, so GH₵263 is left
    expect(left(trip({ totalPesewas: 47_600 }), { payments: [pay('a', 26_300)], refunds: [made('a', 5_000, 5_000)] })).toBe(26_300)
    // All of the deposit back, off the price: the balance is asked for, not another deposit
    const all = { payments: [pay('a', 26_300)], refunds: [made('a', 26_300, 26_300)] }
    expect(left(trip({ totalPesewas: 26_300, depositPesewas: 7_890 }), all)).toBe(26_300)
    expect(charged(trip({ totalPesewas: 26_300, depositPesewas: 7_890 }), all)).toBe(26_300)
  })

  it('takes no more than the price fell, the oldest first, and the rest at the next cheaper day', () => {
    const second = priceOffFrom(52_600, [made('a', 3_000, 0)])
    expect(second).toBe(49_600)
    const two = [made('a', 3_000, 0), made('a', 5_000, 0, { priceOffFromPesewas: second })]
    expect(takeOffPrice(two, 52_600, 48_600).map(r => [r.id, r.priceOffPesewas])).toEqual([['r3000', 3_000], ['r5000', 1_000]])
    expect(takeOffPrice([made('a', 5_000, 1_000)], 51_600, 40_000).map(r => r.priceOffPesewas)).toEqual([5_000])
    expect(takeOffPrice([made('a', 5_000, null), made('a', 3_000, 0, { status: 'failed' })], 52_600, 40_000)).toEqual([])
  })

  it('a wrong date put right takes nothing, nor does the same fall twice', () => {
    expect(takeOffPrice([made('a', 5_000, 0)], 54_600, 52_600)).toEqual([])
    expect(takeOffPrice([made('a', 5_000, 3_000)], 52_600, 49_600)).toEqual([])
    expect(takeOffPrice([made('a', 5_000, 0)], 47_600, 52_600)).toEqual([])
  })

  it('never asks for more after a cheaper move than before it, through any run of moves', () => {
    for (const paid of [10_000, 26_300, 52_600]) {
      for (const refund of [1_000, 5_000, 10_000]) {
        let r = made('a', refund, 0)
        let was = 52_600
        for (const total of [50_000, 54_600, 52_600, 47_600, 52_600, 42_600, 45_000]) {
          const asked = left(trip({ totalPesewas: was }), { payments: [pay('a', paid)], refunds: [r] })!
          r = { ...r, priceOffPesewas: takeOffPrice([r], was, total)[0]?.priceOffPesewas ?? r.priceOffPesewas }
          const now = left(trip({ totalPesewas: total }), { payments: [pay('a', paid)], refunds: [r] })!
          if (total < was) expect(now, `${paid} ${refund} ${was} ${total}`).toBeLessThanOrEqual(asked)
          // Nor ever more than the day costs less what is in
          expect(now).toBeLessThanOrEqual(Math.max(0, total - (paid - refund)))
          was = total
        }
      }
    }
  })

  it('counts for nothing while Paystack has refused it, and once when it was a whole payment', () => {
    expect(left(trip(), { payments: [pay('a', 52_600)], refunds: [made('a', 5_000, 5_000, { status: 'failed' })] })).toBe(0)
    const payments = [pay('a', 26_300), pay('b', 26_300)]
    const refunds = [made('b', 26_300, 26_300)]
    expect(paidForTrip(payments, refunds)).toBe(26_300)
    expect(paidForTrip(notGivenBack(payments, refunds), refunds)).toBe(26_300)
  })

  it('in shares: it comes off the share it was refunded to, and a rise is asked for', () => {
    const payers = [1, 2, 3].map(n => ({ id: `p${n}`, number: n, status: 'paid', sharePesewas: 10_000 }))
    const payments = payers.map(p => pay(`a${p.number}`, 10_000, { payerId: p.id }))
    expect(sharesAfterMove(payers, payments, [made('a2', 6_000, null)], 24_000, 'organiser')).toHaveProperty('error')
    const refunds = [made('a2', 6_000, 6_000)]
    expect(sharesAfterMove(payers, payments, refunds, 24_000, 'organiser', 100, { p2: 6_000 })).toEqual({ changes: [{ id: 'p2', sharePesewas: 4_000 }], parts: [{ number: 2, changePesewas: -6_000 }] })
    const now = payers.map(p => p.number === 2 ? { ...p, sharePesewas: 4_000 } : p)
    expect(left(trip({ split: 'equal', totalPesewas: 24_000 }), { payers: now, payments, refunds })).toBe(0)
    const dearer = [{ ...now[0]!, sharePesewas: 16_000 }, now[1]!, now[2]!]
    expect(left(trip({ split: 'equal', totalPesewas: 30_000 }), { payers: dearer, payments, refunds })).toBe(6_000)
  })

  it('in shares: never off someone else\'s, whoever still owes; what is more of the fall is', () => {
    // GH₵40 left on p1's share; p2 had paid GH₵100 and got GH₵60 back
    const payers = [{ id: 'p1', number: 1, status: 'due', sharePesewas: 10_000 }, { id: 'p2', number: 2, status: 'paid', sharePesewas: 10_000 }]
    const payments = [pay('a1', 6_000, { payerId: 'p1' }), pay('a2', 10_000, { payerId: 'p2' })]
    const refunds = [made('a2', 6_000, 6_000)]
    expect(sharesAfterMove(payers, payments, refunds, 14_000, 'organiser', 100, { p2: 6_000 })).toEqual({ changes: [{ id: 'p2', sharePesewas: 4_000 }], parts: [{ number: 2, changePesewas: -6_000 }] })
    expect(sharesAfterMove(payers, payments, refunds, 12_000, 'organiser', 100, { p2: 6_000 })).toEqual({ changes: [{ id: 'p1', sharePesewas: 8_000 }, { id: 'p2', sharePesewas: 4_000 }], parts: [{ number: 1, changePesewas: -2_000 }, { number: 2, changePesewas: -6_000 }] })
    // The same when the organiser covers p2's
    const covered = [payers[0]!, { ...payers[1]!, status: 'covered' }]
    expect(sharesAfterMove(covered, payments, refunds, 14_000, 'organiser', 100, { p2: 6_000 })).toMatchObject({ parts: [{ number: 2, changePesewas: -6_000 }] })
  })
})
