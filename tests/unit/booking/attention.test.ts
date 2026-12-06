import { describe, expect, it } from 'vitest'
import { attentionMessage } from '../../../layers/booking/shared/utils/attention'

describe('the message to Josh (#313, D83)', () => {
  it('names the booking, the reference and the amount, says what happened and what to do', () => {
    const m = attentionMessage({ kind: 'payment_refunded', bookingCode: 'SNCH-7KQ2MD', reference: 'SNCH-7KQ2MD-1', amountPesewas: 21120, detail: 'Late payment after its places went: refunded in full.' }, 'https://example.test/admin/82brands/system/payments')
    expect(m.subject).toBe('Senchi: A payment was refunded automatically (SNCH-7KQ2MD)')
    expect(m.text).toContain('SNCH-7KQ2MD · SNCH-7KQ2MD-1 · GH₵211.20')
    expect(m.text).toContain('Late payment after its places went')
    expect(m.text).toContain('Next: ')
    expect(m.text).toContain('https://example.test/admin/82brands/system/payments')
  })

  it('works without a booking or amount (a failed daily check)', () => {
    const m = attentionMessage({ kind: 'reconciliation_failed', bookingCode: null, reference: null, amountPesewas: null, detail: '2027-01-10: Paystack could not be reached.' }, 'x')
    expect(m.subject).toBe('Senchi: The daily check with Paystack didn\'t run')
    expect(m.text).toContain('card 7')
  })

  it('shows thousands with commas', () => {
    expect(attentionMessage({ kind: 'payment_mismatch', bookingCode: 'SNCH-AAAAAA', reference: null, amountPesewas: 1_350_000, detail: 'x' }, 'x').text).toContain('GH₵13,500.00')
  })
})
