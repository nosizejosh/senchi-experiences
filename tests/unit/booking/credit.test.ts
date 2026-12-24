import { describe, expect, it } from 'vitest'
import { creditDueOn, creditLeft, creditProblems, creditRefusal, transferRefusal, type CreditAsk } from '../../../layers/booking/shared/utils/credit'
import { invoiceLines } from '../../../layers/booking/shared/utils/corporate'

const ask = (o: Partial<CreditAsk> = {}): CreditAsk => ({ status: 'quoted', totalPesewas: 1_584_000, split: false, paidPesewas: 0, onCredit: false, invoiceInForce: true, terms: { days: 30, limitPesewas: 5_000_000 }, companyActive: true, owedPesewas: 0, overdue: false, lapsed: false, ...o })

describe('credit terms (#583, D254)', () => {
  it('are 1 to 60 days and a limit of GH₵1 to GH₵1,000,000', () => {
    expect(creditProblems({ days: 30, limitPesewas: 5_000_000 })).toEqual([])
    expect(creditProblems({ days: 0, limitPesewas: 5_000_000 }).map(p => p.field)).toEqual(['days'])
    expect(creditProblems({ days: 61, limitPesewas: 5_000_000 }).map(p => p.field)).toEqual(['days'])
    expect(creditProblems({ days: 30, limitPesewas: 99 }).map(p => p.field)).toEqual(['limitPesewas'])
    expect(creditProblems({ days: 30, limitPesewas: 100_000_001 }).map(p => p.field)).toEqual(['limitPesewas'])
    expect(creditProblems({ days: 7.5, limitPesewas: 5_000_000 }).map(p => p.field)).toEqual(['days'])
  })

  it('a booking on credit is due its days after the trip\'s last day', () => {
    expect(creditDueOn('2027-01-28', null, 30)).toBe('2027-02-27')
    expect(creditDueOn('2027-01-28', 2, 30)).toBe('2027-03-01')
    expect(creditDueOn('2027-12-20', 1, 14)).toBe('2028-01-04')
  })

  it('credit left is the limit less what is owed, never below nothing', () => {
    expect(creditLeft(5_000_000, 1_584_000)).toBe(3_416_000)
    expect(creditLeft(5_000_000, 6_000_000)).toBe(0)
  })

  it('a whole booking, priced, unpaid, unsplit, with an invoice, within the credit left, goes on credit', () => {
    expect(creditRefusal(ask())).toBeNull()
    expect(creditRefusal(ask({ status: 'awaiting_payment' }))).toBeNull()
    expect(creditRefusal(ask({ totalPesewas: 5_000_000 }))).toBeNull()
  })

  it('refuses everything else, saying why', () => {
    expect(creditRefusal(ask({ terms: null }))).toMatch(/no credit terms/)
    expect(creditRefusal(ask({ onCredit: true }))).toMatch(/on credit already/)
    expect(creditRefusal(ask({ companyActive: false }))).toMatch(/inactive/)
    expect(creditRefusal(ask({ status: 'requested' }))).toBe('Quote it first.')
    expect(creditRefusal(ask({ status: 'confirmed' }))).toMatch(/only a quote or a booking waiting for payment/)
    expect(creditRefusal(ask({ lapsed: true }))).toMatch(/run out/)
    expect(creditRefusal(ask({ split: true }))).toMatch(/split/)
    expect(creditRefusal(ask({ paidPesewas: 1 }))).toMatch(/paid towards it/)
    expect(creditRefusal(ask({ invoiceInForce: false }))).toMatch(/Issue the invoice first/)
    expect(creditRefusal(ask({ invoicePesewas: 1_500_000 }))).toBe('The invoice in force says GH₵15,000.00, not the booking\'s GH₵15,840.00: issue it again first.')
    expect(creditRefusal(ask({ invoicePesewas: 1_584_000 }))).toBeNull()
    expect(creditRefusal(ask({ overdue: true }))).toMatch(/overdue/)
    expect(creditRefusal(ask({ owedPesewas: 4_000_000 }))).toBe('It is more than the company\'s credit left (GH₵10,000.00 of GH₵50,000.00).')
    expect(creditRefusal(ask({ totalPesewas: 5_000_001 }))).toMatch(/more than the company's credit left/)
  })

  it('a bank transfer is recorded on a booking on credit, up to what is left, on a day not to come, with a reference', () => {
    const b = { onCredit: true, status: 'confirmed', leftPesewas: 1_584_000 }
    const t = { amountPesewas: 1_000_000, receivedOn: '2027-02-10', reference: 'GCB FT2704112' }
    expect(transferRefusal(t, b, '2027-02-11')).toBeNull()
    expect(transferRefusal({ ...t, amountPesewas: 1_584_000 }, b, '2027-02-11')).toBeNull()
    // The database takes GH₵1,000,000 at most in one entry (#687)
    const huge = { ...b, leftPesewas: 150_000_000 }
    expect(transferRefusal({ ...t, amountPesewas: 100_000_000 }, huge, '2027-02-11')).toBeNull()
    expect(transferRefusal({ ...t, amountPesewas: 100_000_001 }, huge, '2027-02-11')).toMatch(/One entry is at most .*1,000,000.*in parts/)
    expect(transferRefusal(t, { ...b, onCredit: false }, '2027-02-11')).toMatch(/only on a booking on credit/)
    expect(transferRefusal(t, { ...b, status: 'cancelled' }, '2027-02-11')).toMatch(/nothing more is due/)
    expect(transferRefusal({ ...t, amountPesewas: 1_584_001 }, b, '2027-02-11')).toBe('That is more than is left to pay (GH₵15,840.00).')
    expect(transferRefusal({ ...t, amountPesewas: 0 }, b, '2027-02-11')).toMatch(/amount/)
    expect(transferRefusal({ ...t, receivedOn: '2027-02-12' }, b, '2027-02-11')).toMatch(/future/)
    expect(transferRefusal({ ...t, receivedOn: '2027-02-30x' }, b, '2027-02-11')).toMatch(/the day it reached/)
    expect(transferRefusal({ ...t, reference: 'ab' }, b, '2027-02-11')).toMatch(/reference/)
    expect(transferRefusal({ ...t, reference: 'FT<script>' }, b, '2027-02-11')).toMatch(/reference/)
  })

  it('an invoice on credit says the whole amount is due by its day, not a deposit', () => {
    const content = {
      seller: { name: '82Brands', tin: null }, buyer: { name: 'Acme Ghana Ltd', address: null, tin: null }, po: null,
      booking: { code: 'SNCH-CRED01', occasion: 'Team day-out', date: '2027-01-28', nights: null, guests: 20 },
      lines: [{ label: 'Resort day pass with lunch', date: '2027-01-28', units: 20, unitLabel: '20 people', amountPesewas: 1_584_000, netPesewas: 1_584_000 }],
      discountPesewas: 0, totalPesewas: 1_584_000, netPesewas: 1_584_000, taxes: [], depositPesewas: 792_000, balancePesewas: 792_000, balanceDueDate: '2027-01-21', payBy: '2027-01-02', terms: null
    }
    const text = invoiceLines({ number: 'INV-2027-0001', issuedOn: '2027-01-01', status: 'issued', content }, { state: 'unpaid', receivedPesewas: 0, leftPesewas: 1_584_000, creditDueOn: '2027-02-27' }).join('\n')
    expect(text).toContain('On credit: due in full by 2027-02-27.')
    expect(text).not.toContain('Deposit')
    expect(text).not.toContain('The deposit secures the day')
    const plain = invoiceLines({ number: 'INV-2027-0001', issuedOn: '2027-01-01', status: 'issued', content }, { state: 'unpaid', receivedPesewas: 0, leftPesewas: 1_584_000 }).join('\n')
    expect(plain).toContain('Deposit')
  })
})
