/**
 * Refunds under GH₵1, which Paystack refuses (#981, D390): rounded up, kept
 * apart from what was owed, so what is left on the payment falls by all of it
 * and what is still to pay by none of it.
 */
import { describe, expect, it } from 'vitest'
import { bookingMoney, ownedAmounts, paymentNet } from '../../../layers/booking/shared/utils/payments'
import { REFUND_DEFAULTS, roundedUp, sentPesewas, TOO_SMALL } from '../../../layers/booking/shared/utils/refundRules'

describe('what is added to a small refund', () => {
  it.each([
    [30, 5000, 70], [99, 100, 1], [1, 100, 99],
    // Big enough already
    [100, 5000, 0], [101, 5000, 0],
    // Less than GH₵1 left on the payment: nothing can go
    [30, 99, 0], [30, 30, 0],
    [0, 5000, 0]
  ])('%i owed with %i left: %i added', (owed, left, added) => expect(roundedUp(owed, left, 'round_up')).toBe(added))
  it('nothing when the rule leaves it for a person', () => expect(roundedUp(30, 5000, 'by_hand')).toBe(0))
  it('rounds up unless a sys-admin says otherwise', () => expect(REFUND_DEFAULTS.small).toBe('round_up'))
  it('its words fit card 8, which cuts at 150', () => expect(TOO_SMALL.length).toBeLessThanOrEqual(150))
})

describe('the booking\'s sums', () => {
  const pay = { id: 'p', payerId: 'x', amountPesewas: 10_000, status: 'success' }
  for (const status of ['pending', 'processed']) {
    const back = [{ paymentId: 'p', amountPesewas: 30, roundedUpPesewas: 70, status, reason: 'cancelled' }]
    it(`${status}: GH₵99 can still go back, and GH₵99.70 still counts as paid`, () => {
      expect(paymentNet(pay, back).refundable).toBe(9_900)
      const m = bookingMoney([pay], back)
      expect(m.netPesewas - m.refundPendingPesewas).toBe(9_970)
    })
  }
  it('refused: nothing went', () => expect(paymentNet(pay, [{ paymentId: 'p', amountPesewas: 30, roundedUpPesewas: 70, status: 'failed' }]).refundable).toBe(10_000))
  it('a payer sharing the bill isn\'t asked for the 70 pesewas', () => {
    expect(ownedAmounts([pay], [{ paymentId: 'p', amountPesewas: 30, roundedUpPesewas: 70, status: 'processed', reason: 'overpaid' }])[0]!.amountPesewas).toBe(9_970)
  })
  it('the payer got both parts', () => {
    expect(sentPesewas({ amountPesewas: 30, roundedUpPesewas: 70 })).toBe(100)
    expect(paymentNet(pay, [{ paymentId: 'p', amountPesewas: 30, roundedUpPesewas: 70, status: 'processed' }]).sentBack).toBe(100)
  })
})
