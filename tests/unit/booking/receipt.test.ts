import { describe, expect, it } from 'vitest'
import { cedis, ghanaDate, receiptMessage, receiptSettings, type ReceiptInput } from '../../../layers/booking/shared/utils/receipt'

const base: ReceiptInput = {
  kind: 'payment', brand: { name: 'Site Name', short: 'Site Name', tagline: '' }, sellerName: 'Seller Ltd, Accra', link: 'https://site.test/booking/SNCH-7KQ2MD?token=t',
  code: 'SNCH-7KQ2MD', tripDate: '2027-03-10', amountPesewas: 34740, reference: 'SNCH-7KQ2MD-1', at: '2026-12-15T09:30:00Z',
  channel: 'mobile_money', paidPesewas: 34740, refundedPesewas: 0, towardPesewas: 34740, leftPesewas: 81060, totalPesewas: 115800, balanceDueDate: '2027-03-03'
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
    const m = receiptMessage({ ...base, amountPesewas: 81060, paidPesewas: 115800, towardPesewas: 115800, leftPesewas: 0 })
    expect(m.text).toContain('Paid so far: GH₵1,158.00 of GH₵1,158.00')
    expect(m.text).not.toContain('Still to pay')
  })

  it('a payment on a booking that had ended, or more than it needed, says it is coming back and not what is left', () => {
    const late = receiptMessage({ ...base, goingBack: 'late_payment' }).text
    expect(late).toContain('This booking had already ended, so this payment is being refunded in full.')
    expect(late).not.toContain('Still to pay')
    const over = receiptMessage({ ...base, amountPesewas: 115800, paidPesewas: 231600, goingBack: 'overpaid' }).text
    expect(over).toContain('This was more than the booking needed, so this payment is being refunded in full.')
    expect(over).not.toContain('Paid so far')
  })

  it('what is still to pay is what checkout asks for, whatever was given back (#918)', () => {
    expect(receiptMessage({ ...base, paidPesewas: 115800, refundedPesewas: 10000, towardPesewas: 115800, leftPesewas: 0 }).text).toContain('Paid so far: GH₵1,158.00 of GH₵1,158.00')
    expect(receiptMessage({ ...base, paidPesewas: 115800, refundedPesewas: 10000, towardPesewas: 115800, leftPesewas: 0 }).text).not.toContain('Still to pay')
  })

  it('a payment by a card taxed at its sale says so (#568)', () => {
    expect(receiptMessage({ ...base, cardTaxedAtSale: true, giftCardLast4: 'K7Q2' }).text).toContain('This payment of GH₵347.40 was by a gift card whose taxes were charged when the card was bought, so they aren\'t charged again.')
  })

  it('a refund says what part of the taxes it takes back (#568)', () => {
    const m = receiptMessage({ ...base, kind: 'refund', amountPesewas: 25000, refundedPesewas: 25000, at: '2026-12-16T10:00:00Z', refundTaxes: { lines: [{ label: 'VAT', rateBp: 1500, amountPesewas: 3099 }, { label: 'NHIL', rateBp: 250, amountPesewas: 517 }], more: true } })
    expect(m.text).toContain('The refund of GH₵250.00 takes back:\n  VAT 15%: GH₵30.99\n  NHIL 2.5%: GH₵5.17\n  its share of other taxes and levies')
    expect(receiptMessage({ ...base, kind: 'refund', amountPesewas: 25000, refundedPesewas: 25000, at: '2026-12-16T10:00:00Z', refundTaxes: null }).text).not.toContain('takes back')
  })

  it('a refund: how much, to which payment, when it shows', () => {
    const m = receiptMessage({ ...base, kind: 'refund', amountPesewas: 5000, refundedPesewas: 5000, at: '2026-12-16T10:00:00Z' })
    expect(m.subject).toBe('Refund: GH₵50.00 for SNCH-7KQ2MD')
    expect(m.text).toContain('Refunded: GH₵50.00 on 16 Dec 2026, to the card or mobile money account that paid SNCH-7KQ2MD-1')
    expect(m.text).toContain('Paid in all: GH₵347.40; refunded in all: GH₵50.00')
    expect(m.text).toContain('Sold by Seller Ltd, Accra.')
  })

  it('settings come only from the environment: nothing missing, or the names of what is', () => {
    const env = { NUXT_APP_NOTIFY_EMAIL: 'receipts@site.test', NUXT_PUBLIC_BRAND_NAME: 'Site Name', NUXT_PUBLIC_SELLER_NAME: 'Seller Ltd', NUXT_APP_URL: 'https://site.test/' }
    expect(receiptSettings(env)).toMatchObject({ from: 'receipts@site.test', brand: { name: 'Site Name', short: 'Site Name', tagline: '' }, sellerName: 'Seller Ltd', base: 'https://site.test', missing: [] })
    expect(receiptSettings({ NUXT_PUBLIC_BRAND_NAME: 'Site Name' }).missing).toEqual(['NUXT_APP_NOTIFY_EMAIL', 'NUXT_PUBLIC_SELLER_NAME', 'NUXT_APP_URL'])
    // The retired app-name settings still count for one release (D355); with none, the default name never signs a receipt
    expect(receiptSettings({ NUXT_APP_NAME: 'Old Name' })).toMatchObject({ brand: { name: 'Old Name' } })
    expect(receiptSettings({ NUXT_APP_NAME: 'Old Name' }).missing).not.toContain('NUXT_PUBLIC_BRAND_NAME')
    expect(receiptSettings({}).missing).toHaveLength(4)
    expect(receiptSettings({}).missing).toContain('NUXT_PUBLIC_BRAND_NAME')
  })
})

describe('receipts itemise taxes (#549, D215)', () => {
  const deposit = { ...base, amountPesewas: 15000, paidPesewas: 15000, towardPesewas: 15000, leftPesewas: 35000, totalPesewas: 50000 }
  const taxes = { lines: [{ label: 'VAT', rateBp: 1500, amountPesewas: 6198 }, { label: 'NHIL', rateBp: 250, amountPesewas: 1033 }, { label: 'GETFund levy', rateBp: 250, amountPesewas: 1033 }, { label: 'Tourism levy', rateBp: 100, amountPesewas: 413 }], more: false }

  it('each tax in the total, with its rate, and the seller\'s TIN while VAT is charged', () => {
    const m = receiptMessage({ ...deposit, taxes, vatNumber: 'C0012345678' })
    expect(m.text).toContain([
      'The total of GH₵500.00 includes:',
      '  VAT 15%: GH₵61.98',
      '  NHIL 2.5%: GH₵10.33',
      '  GETFund levy 2.5%: GH₵10.33',
      '  Tourism levy 1%: GH₵4.13'
    ].join('\n'))
    expect(m.text).toContain('Sold by Seller Ltd, Accra, TIN C0012345678.')
  })

  it('taxes not itemised: one line; no taxes: nothing, and no TIN', () => {
    expect(receiptMessage({ ...deposit, taxes: { lines: [], more: true } }).text).toContain('The total of GH₵500.00 includes:\n  taxes and levies')
    const none = receiptMessage(deposit).text
    expect(none).not.toContain('includes')
    expect(none).toContain('Sold by Seller Ltd, Accra.')
  })
})
