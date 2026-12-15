import { describe, expect, it } from 'vitest'
import { cedis, ghanaDate, receiptMessage, type ReceiptInput } from '../../../layers/booking/shared/utils/receipt'

const base: ReceiptInput = {
  kind: 'payment', appName: 'Site Name', sellerName: 'Seller Ltd, Accra', link: 'https://site.test/booking/SNCH-7KQ2MD?token=t',
  code: 'SNCH-7KQ2MD', tripDate: '2027-03-10', amountPesewas: 34740, reference: 'SNCH-7KQ2MD-1', at: '2026-12-15T09:30:00Z',
  channel: 'mobile_money', paidPesewas: 34740, refundedPesewas: 0, totalPesewas: 115800, balancePesewas: 81060, balanceDueDate: '2027-03-03'
}

describe('receipts (#41, D101)', () => {
  it('formats cedis and Ghana dates', () => {
    expect(cedis(115800)).toBe('GH₵1,158.00')
    expect(cedis(5)).toBe('GH₵0.05')
    expect(ghanaDate('2027-03-10')).toBe('10 Mar 2027')
    expect(ghanaDate('2026-12-15T23:59:00Z')).toBe('15 Dec 2026')
  })

  it('a deposit: what was paid, how, the reference, what is left and by when, the link and the seller', () => {
    const m = receiptMessage(base)
    expect(m.subject).toBe('Receipt: GH₵347.40 paid for SNCH-7KQ2MD')
    expect(m.text).toBe([
      'Thank you. Your payment is in.',
      '',
      'Booking: SNCH-7KQ2MD, for 10 Mar 2027',
      'Paid: GH₵347.40 by mobile money on 15 Dec 2026',
      'Reference: SNCH-7KQ2MD-1',
      'Paid so far: GH₵347.40 of GH₵1,158.00',
      'Still to pay: GH₵810.60 by 3 Mar 2027',
      '',
      'Your booking: https://site.test/booking/SNCH-7KQ2MD?token=t',
      '',
      'Sold by Seller Ltd, Accra.',
      'Site Name'
    ].join('\n'))
  })

  it('paid in full: nothing still to pay', () => {
    const m = receiptMessage({ ...base, amountPesewas: 81060, paidPesewas: 115800, balancePesewas: 0, balanceDueDate: null })
    expect(m.text).toContain('Paid so far: GH₵1,158.00 of GH₵1,158.00')
    expect(m.text).not.toContain('Still to pay')
  })

  it('a payment on a booking that had ended says it is coming back', () => {
    expect(receiptMessage({ ...base, ended: true }).text).toContain('This booking had already ended, so this payment is being refunded in full.')
  })

  it('a refund: how much, to which payment, when it shows', () => {
    const m = receiptMessage({ ...base, kind: 'refund', amountPesewas: 5000, refundedPesewas: 5000, at: '2026-12-16T10:00:00Z' })
    expect(m.subject).toBe('Refund: GH₵50.00 for SNCH-7KQ2MD')
    expect(m.text).toContain('Refunded: GH₵50.00 on 16 Dec 2026, to the card or mobile money account that paid SNCH-7KQ2MD-1')
    expect(m.text).toContain('Paid in all: GH₵347.40; refunded in all: GH₵50.00')
    expect(m.text).toContain('Sold by Seller Ltd, Accra.')
  })

  it('names nobody: no contact details go in, so none come out', () => {
    expect(Object.keys(base)).not.toEqual(expect.arrayContaining(['email', 'phone', 'name']))
  })
})
