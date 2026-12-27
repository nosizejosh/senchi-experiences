/** The guest's booking screens (#311): words, terms, contact, countdown, key */
import { describe, expect, it } from 'vitest'
import { BOOKING_ENDED, checkingPayment, contactProblem, FIRST_PAYMENT, guestPayAmount, holdLeft, keyAfterEnded, keyFor, PAYABLE, statusWords, submissionSig } from '../../../layers/booking/shared/utils/guestBooking'
import { termsLine } from '../../../layers/catalogue/shared/utils/cancellation'

const D9 = [{ minDaysBefore: 14, refundPercent: 100 }, { minDaysBefore: 7, refundPercent: 50 }, { minDaysBefore: 0, refundPercent: 0 }]

describe('termsLine', () => {
  it('says the launch terms in one line', () => {
    expect(termsLine(D9)).toBe('Cancel 14 or more days before for a full refund, 7 to 13 days before for half, and no refund within 7 days.')
  })
  it('reads other tiers in any order', () => {
    expect(termsLine([{ minDaysBefore: 0, refundPercent: 0 }, { minDaysBefore: 3, refundPercent: 100 }])).toBe('Cancel 3 or more days before for a full refund, and no refund within 3 days.')
    expect(termsLine([{ minDaysBefore: 0, refundPercent: 100 }])).toBe('Cancel any time before for a full refund.')
    expect(termsLine([{ minDaysBefore: 0, refundPercent: 0 }])).toBe('No refund.')
    expect(termsLine([{ minDaysBefore: 30, refundPercent: 100 }, { minDaysBefore: 10, refundPercent: 25 }, { minDaysBefore: 0, refundPercent: 0 }])).toBe('Cancel 30 or more days before for a full refund, 10 to 29 days before for 25% back, and no refund within 10 days.')
  })
  it('says nothing without tiers', () => {
    expect(termsLine([])).toBeNull()
    expect(termsLine(null)).toBeNull()
  })
})

describe('statusWords', () => {
  it('has words for every status', () => {
    for (const s of ['requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed', 'cancelled', 'refunded', 'expired']) {
      expect(statusWords(s).headline).not.toBe('Your booking')
    }
    expect(statusWords('expired', { paidAny: true }).line).toContain('goes back the way you paid')
    expect(statusWords('confirmed', { balancePesewas: 0 }).line).toBe('Your places are yours.')
    expect([...PAYABLE].sort()).toEqual(['awaiting_payment', 'balance_due', 'confirmed', 'quoted'])
    expect([...FIRST_PAYMENT].sort()).toEqual(['awaiting_payment', 'quoted'])
  })
})

describe('contactProblem', () => {
  it('needs a name and a phone or email the server takes', () => {
    expect(contactProblem({ name: '', phone: '0241234567', email: '' })).toBe('Tell me your name.')
    expect(contactProblem({ name: 'Ama', phone: '', email: '' })).toContain('phone number or an email')
    expect(contactProblem({ name: 'Ama', phone: '024 123', email: '' })).toContain('phone number doesn\'t look right')
    expect(contactProblem({ name: 'Ama', phone: '', email: 'ama@' })).toBe('That email doesn\'t look right.')
    expect(contactProblem({ name: 'Ama', phone: '024 123 4567', email: '' })).toBeNull()
    expect(contactProblem({ name: 'Ama', phone: '', email: 'ama@example.com' })).toBeNull()
  })
})

describe('holdLeft', () => {
  it('counts down minutes and seconds', () => {
    const now = Date.parse('2026-12-06T12:00:00Z')
    expect(holdLeft('2026-12-06T12:12:40Z', now)).toBe('12:40')
    expect(holdLeft('2026-12-06T12:00:00.500Z', now)).toBe('0:01')
    expect(holdLeft('2026-12-06T11:59:59Z', now)).toBeNull()
    expect(holdLeft(null, now)).toBeNull()
  })
})

describe('keyFor', () => {
  const make = () => '11111111-1111-4111-8111-111111111111'
  it('keeps the key for the same submission and makes one for a new one', () => {
    const a = submissionSig({ theme: 'x', guests: 2, contact: { name: 'Ama', phone: '1' } })
    const b = submissionSig({ contact: { phone: '1', name: 'Ama' }, guests: 2, theme: 'x' })
    expect(a).toBe(b)
    const saved = { sig: a, key: '22222222-2222-4222-8222-222222222222' }
    expect(keyFor(saved, b, make)).toBe(saved)
    expect(keyFor(saved, submissionSig({ theme: 'x', guests: 3 }), make).key).toBe(make())
    expect(keyFor(null, a, make).key).toBe(make())
    expect(keyFor({ sig: a, key: 'nonsense' }, a, make).key).toBe(make())
  })
})

describe('keyAfterEnded: the same trip again once its booking has ended (#958, D396)', () => {
  const make = () => '11111111-1111-4111-8111-111111111111'
  const ended = { sig: 'a', key: '22222222-2222-4222-8222-222222222222' }
  it('makes a new key for the same trip', () => {
    expect(keyAfterEnded(ended, ended, make)).toEqual({ sig: 'a', key: make() })
    expect(keyAfterEnded(ended, null, make)).toEqual({ sig: 'a', key: make() })
  })
  it('takes the one another tab kept for the same trip meanwhile, never one for another trip', () => {
    const other = { sig: 'a', key: '33333333-3333-4333-8333-333333333333' }
    expect(keyAfterEnded(ended, other, make)).toBe(other)
    expect(keyAfterEnded(ended, { ...other, sig: 'b' }, make)).toEqual({ sig: 'a', key: make() })
  })
  it('counts only a booking that is over: one still to pay, with a partner or booked keeps its key', () => {
    expect([...BOOKING_ENDED].sort()).toEqual(['cancelled', 'expired', 'refunded'])
  })
})

describe('guestPayAmount: Pay asks for what checkout charges (#600)', () => {
  // Three equal shares of GH₵411 paid in full; Kwame has paid his. The old sum gave GH₵0 (deposit less paid)
  const b = { status: 'awaiting_payment', depositPesewas: 41_100, totalPesewas: 123_300, netPesewas: 41_100 }
  it('a split booking: the booker\'s own share due, as the server sent it, never a sum of the booking\'s totals', () => {
    expect(guestPayAmount({ ...b, splitDuePesewas: 41_100 })).toBe(41_100)
    expect(guestPayAmount({ ...b, status: 'confirmed', splitDuePesewas: 27_400 })).toBe(27_400)
    // Her part paid: nothing, so the page shows no Pay
    expect(guestPayAmount({ ...b, splitDuePesewas: 0 })).toBe(0)
  })
  it('not split: what is left of the deposit first, then of the total', () => {
    expect(guestPayAmount({ status: 'awaiting_payment', depositPesewas: 30_000, totalPesewas: 100_000, netPesewas: 10_000, splitDuePesewas: null })).toBe(20_000)
    expect(guestPayAmount({ status: 'quoted', depositPesewas: null, totalPesewas: 100_000, netPesewas: 0 })).toBe(100_000)
    expect(guestPayAmount({ status: 'confirmed', depositPesewas: 30_000, totalPesewas: 100_000, netPesewas: 30_000 })).toBe(70_000)
    expect(guestPayAmount({ status: 'balance_due', depositPesewas: 30_000, totalPesewas: null, netPesewas: 30_000 })).toBe(null)
  })
})

describe('checkingPayment: only the booker\'s own open attempt hides Pay (#624)', () => {
  const mine = { status: 'initialized', byBooker: true }
  const esis = { status: 'initialized', byBooker: false }
  it('another payer\'s open checkout does not make the organiser wait', () => {
    expect(checkingPayment({ status: 'awaiting_payment', payments: [esis] })).toBe(false)
  })
  it('the booker\'s own open attempt does', () => {
    expect(checkingPayment({ status: 'awaiting_payment', payments: [mine] })).toBe(true)
    expect(checkingPayment({ status: 'quoted', payments: [esis, mine] })).toBe(true)
  })
  it('settled or abandoned attempts, and bookings past the first payment, never do', () => {
    expect(checkingPayment({ status: 'awaiting_payment', payments: [{ status: 'abandoned', byBooker: true }, { status: 'success', byBooker: true }] })).toBe(false)
    expect(checkingPayment({ status: 'balance_due', payments: [mine] })).toBe(false)
  })
})
