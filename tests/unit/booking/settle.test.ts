import { describe, expect, it } from 'vitest'
import { noticeData, outcomeOfCharge, statusAfterRefund } from '../../../layers/booking/shared/utils/settle'

const base = { placesTaken: true, anyRequested: false, paidPesewas: 30000, totalPesewas: 100000 }

describe('split payment: the booking waits for every share (#101, D178)', () => {
  it('a share that leaves some unpaid keeps it awaiting payment, places held', () => {
    expect(outcomeOfCharge('awaiting_payment', { ...base, split: true })).toEqual({ kind: 'advance', status: 'awaiting_payment', steps: [] })
  })
  it('the last share confirms it and goes on to paid', () => {
    expect(outcomeOfCharge('awaiting_payment', { ...base, paidPesewas: 100000, split: true })).toEqual({ kind: 'advance', status: 'paid', steps: ['confirmed', 'paid'] })
  })
  it('a share after the deadline goes back, even if the places are free', () => {
    expect(outcomeOfCharge('expired', { ...base, paidPesewas: 100000, split: true })).toEqual({ kind: 'refund', reason: 'late_payment' })
  })
})

describe('where a booking goes when money arrives (#37)', () => {
  it('a deposit confirms; paying in full goes on to paid', () => {
    expect(outcomeOfCharge('awaiting_payment', base)).toEqual({ kind: 'advance', status: 'confirmed', steps: ['confirmed'] })
    expect(outcomeOfCharge('awaiting_payment', { ...base, paidPesewas: 100000 })).toEqual({ kind: 'advance', status: 'paid', steps: ['confirmed', 'paid'] })
  })

  it('waits for the partner when a line still needs their yes', () => {
    expect(outcomeOfCharge('awaiting_payment', { ...base, anyRequested: true })).toEqual({ kind: 'advance', status: 'awaiting_partner', steps: ['awaiting_partner'] })
  })

  it('a late payment confirms if the places could be taken again, and goes back if not', () => {
    expect(outcomeOfCharge('expired', base)).toEqual({ kind: 'advance', status: 'confirmed', steps: ['confirmed'] })
    expect(outcomeOfCharge('expired', { ...base, placesTaken: false })).toEqual({ kind: 'refund', reason: 'late_payment' })
  })

  it('the balance makes a confirmed booking paid', () => {
    expect(outcomeOfCharge('confirmed', { ...base, paidPesewas: 100000 })).toEqual({ kind: 'advance', status: 'paid', steps: ['paid'] })
    expect(outcomeOfCharge('balance_due', { ...base, paidPesewas: 100000 })).toEqual({ kind: 'advance', status: 'paid', steps: ['paid'] })
    expect(outcomeOfCharge('confirmed', base)).toEqual({ kind: 'advance', status: 'confirmed', steps: [] })
  })

  it('a second payment for something already paid goes back, as does money for a cancelled booking', () => {
    expect(outcomeOfCharge('paid', { ...base, paidPesewas: 130000 })).toEqual({ kind: 'refund', reason: 'overpaid' })
    expect(outcomeOfCharge('cancelled', base)).toEqual({ kind: 'refund', reason: 'cancelled' })
    expect(outcomeOfCharge('refunded', base)).toEqual({ kind: 'refund', reason: 'cancelled' })
  })
})

describe('after a refund is processed (#37)', () => {
  it('an ended booking with nothing kept is refunded; anything else keeps its status', () => {
    expect(statusAfterRefund('expired', { paidPesewas: 30000, netPesewas: 0, refundPendingPesewas: 0 })).toBe('refunded')
    expect(statusAfterRefund('expired', { paidPesewas: 30000, netPesewas: 0, refundPendingPesewas: 100 })).toBe('expired')
    expect(statusAfterRefund('paid', { paidPesewas: 130000, netPesewas: 100000, refundPendingPesewas: 0 })).toBe('paid')
  })
})

describe('what a notice keeps (#37, D23)', () => {
  it('keeps ids, references and amounts, never the customer', () => {
    const n = noticeData('charge.success', { id: 42, reference: 'SNCH-7KQ2MD-1', amount: 30000, currency: 'GHS', status: 'success', channel: 'mobile_money', paid_at: '2027-01-11T10:00:00Z', customer: { email: 'guest@example.com', phone: '+233240000000' }, authorization: { last4: '4081' } })
    expect(n.key).toBe('charge.success:42')
    expect(n.reference).toBe('SNCH-7KQ2MD-1')
    expect(JSON.stringify(n)).not.toMatch(/guest@|233240000000|4081/)
  })

  it('a refund points at the payment it returns', () => {
    expect(noticeData('refund.processed', { id: 7, transaction_reference: 'SNCH-7KQ2MD-1', amount: 30000 }).reference).toBe('SNCH-7KQ2MD-1')
    const n = noticeData('refund.processed', { id: 8, transaction: { id: 42, reference: 'SNCH-7KQ2MD-2' } })
    expect(n.reference).toBe('SNCH-7KQ2MD-2')
    expect(n.data.transactionId).toBe(42)
  })
})

describe('paying a quote (#39)', () => {
  it('confirms on the deposit and goes on to paid when the whole quote is in', () => {
    expect(outcomeOfCharge('quoted', base)).toEqual({ kind: 'advance', status: 'confirmed', steps: ['confirmed'] })
    expect(outcomeOfCharge('quoted', { ...base, paidPesewas: 100000 })).toEqual({ kind: 'advance', status: 'paid', steps: ['confirmed', 'paid'] })
  })
  it('keeps a split quote waiting as a quote until every share is in (#534, D221)', () => {
    expect(outcomeOfCharge('quoted', { ...base, split: true })).toEqual({ kind: 'advance', status: 'quoted', steps: [] })
    expect(outcomeOfCharge('quoted', { ...base, paidPesewas: 100000, split: true })).toEqual({ kind: 'advance', status: 'paid', steps: ['confirmed', 'paid'] })
  })
})
