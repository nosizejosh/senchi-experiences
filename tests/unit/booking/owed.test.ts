import { describe, expect, it } from 'vitest'
import { whatIsLeft, type OwedBooking, type OwedMoney } from '../../../layers/booking/shared/utils/owed'
import { nextCharge, type PaymentRow, type RefundRow } from '../../../layers/booking/shared/utils/payments'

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
