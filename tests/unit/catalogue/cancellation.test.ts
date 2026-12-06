/** Cancellation terms (D9, D62, D75): own terms, refund shares and refunds */
import { describe, expect, it } from 'vitest'
import { cancellationRefund, daysBefore, LAUNCH_TERMS, ownTerms, refundPercent, termsLine } from '../../../layers/catalogue/shared/utils/cancellation'

// A partner's own terms from Schedule A: free up to 72 hours (3 days), then the partner keeps everything
const SHORT = [{ minDaysBefore: 3, partnerKeepsPercent: 0 }, { minDaysBefore: 0, partnerKeepsPercent: 100 }]

describe('own terms', () => {
  it('turns what the partner keeps into what the guest gets back', () => {
    expect(ownTerms(SHORT)).toEqual([{ minDaysBefore: 3, refundPercent: 100 }, { minDaysBefore: 0, refundPercent: 0 }])
    expect(ownTerms([{ minDaysBefore: 0, partnerKeepsPercent: 100 }, { minDaysBefore: 7, partnerKeepsPercent: 25 }])).toEqual([{ minDaysBefore: 7, refundPercent: 75 }, { minDaysBefore: 0, refundPercent: 0 }])
    expect(ownTerms(null)).toBeNull()
    expect(ownTerms([])).toBeNull()
  })
  it('reads in words', () => {
    expect(termsLine(ownTerms(SHORT))).toBe('Cancel 3 or more days before for a full refund, and no refund within 3 days.')
    expect(termsLine(LAUNCH_TERMS)).toBe('Cancel 14 or more days before for a full refund, 7 to 13 days before for half, and no refund within 7 days.')
  })
})

describe('refunds', () => {
  it('finds the share for the days left', () => {
    expect([20, 14, 13, 7, 6, 0, -1].map(d => refundPercent(LAUNCH_TERMS, d))).toEqual([100, 100, 50, 50, 0, 0, 0])
    expect(daysBefore('2027-03-13', '2027-03-03')).toBe(10)
  })
  const lines = [
    { amountPesewas: 211_200, terms: null }, // the cruise, by the booking's terms
    { amountPesewas: 48_300, terms: ownTerms(SHORT) } // the lunch, by its own
  ]
  it('applies the launch terms and a product\'s own terms line by line', () => {
    // 10 days before: the cruise keeps half (105,600), the lunch nothing; paid in full 259,500
    expect(cancellationRefund({ daysBefore: 10, paidPesewas: 259_500, lines, policy: LAUNCH_TERMS })).toEqual({ keptPesewas: 105_600, refundPesewas: 153_900 })
    // 20 days before: everything back
    expect(cancellationRefund({ daysBefore: 20, paidPesewas: 259_500, lines, policy: LAUNCH_TERMS })).toEqual({ keptPesewas: 0, refundPesewas: 259_500 })
    // 2 days before: nothing back from either
    expect(cancellationRefund({ daysBefore: 2, paidPesewas: 259_500, lines, policy: LAUNCH_TERMS })).toEqual({ keptPesewas: 259_500, refundPesewas: 0 })
    // 5 days before: the cruise keeps all, the lunch (own terms, 3 days) gives all back
    expect(cancellationRefund({ daysBefore: 5, paidPesewas: 259_500, lines, policy: LAUNCH_TERMS })).toEqual({ keptPesewas: 211_200, refundPesewas: 48_300 })
  })
  it('refunds only what was paid above what is kept', () => {
    // A 30% deposit (77,850) 10 days before: 105,600 is kept, so nothing comes back and nothing more is asked
    expect(cancellationRefund({ daysBefore: 10, paidPesewas: 77_850, lines, policy: LAUNCH_TERMS })).toEqual({ keptPesewas: 105_600, refundPesewas: 0 })
    // Unpriced lines keep nothing
    expect(cancellationRefund({ daysBefore: 1, paidPesewas: 0, lines: [{ amountPesewas: null, terms: null }], policy: LAUNCH_TERMS })).toEqual({ keptPesewas: 0, refundPesewas: 0 })
  })
  it('rounds what is kept up and refunds down', () => {
    expect(cancellationRefund({ daysBefore: 10, paidPesewas: 1001, lines: [{ amountPesewas: 1001, terms: null }], policy: LAUNCH_TERMS })).toEqual({ keptPesewas: 501, refundPesewas: 500 })
  })
})
