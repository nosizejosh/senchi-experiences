import { describe, expect, it } from 'vitest'
import { cleanPo, sponsorBilling, SPONSOR_INVOICE_RE, sponsorInvoiceLines, sponsorInvoiceNumber, sponsorMonths, sponsorMonthsText } from '../../../layers/trails/shared/utils/sponsorInvoice'
import { brandInvoiceLines } from '../../../layers/themes/shared/utils/hostBrand'

const content = { seller: { name: '82Brands', tin: null }, buyer: { name: 'Hill Road Mall Ltd', address: 'Hill Road\nAccra', tin: 'C0012345678' }, po: 'PO 12', from: '2027-03-13', to: '2027-03-13', totalPesewas: 120000, netPesewas: 100000, taxes: [{ label: 'VAT', rateBp: 2000, amountPesewas: 20000 }] }

describe('a sponsor\'s invoice (#1338, D526)', () => {
  it('has its own series', () => {
    expect(sponsorInvoiceNumber(2027, 1)).toBe('SPN-2027-0001')
    expect([sponsorInvoiceNumber(2027, 12345), 'BRD-2027-0001', 'SPN-27-1'].map(n => SPONSOR_INVOICE_RE.test(n))).toEqual([true, false, false])
  })
  it('says what it is for by the day, never the hunt\'s title, and how it stands', () => {
    const lines = (o: { paidOn?: string, voidReason?: string } = {}) => sponsorInvoiceLines({ number: 'SPN-2027-0001', issuedOn: '2027-03-01', paidOn: o.paidOn ?? null, voidReason: o.voidReason ?? null, content }).join('\n')
    expect(lines()).toMatch(/Invoice SPN-2027-0001[\s\S]*Hill Road Mall Ltd, TIN C0012345678[\s\S]*Sponsorship of a treasure hunt on 2027-03-13[\s\S]*1,200\.00[\s\S]*VAT 20%[\s\S]*200\.00[\s\S]*Due by bank transfer/)
    expect(lines()).not.toMatch(/Host brand|logo and colours/)
    expect(lines({ paidOn: '2027-03-05' })).toContain('Paid 2027-03-05. Thank you.')
    expect(lines({ voidReason: 'Wrong name' })).toMatch(/^VOID: Wrong name[\s\S]*This invoice is void\./)
    // A host's own add-on still says what it always did
    expect(brandInvoiceLines({ number: 'BRD-2027-0001', issuedOn: '2027-03-01', status: 'issued', paidOn: null, voidReason: null, content }).join('\n')).toContain('Host brand add-on, 2027-03-13 to 2027-03-13')
  })
  it('is made out to a registered name, by the companies\' rules', () => {
    expect(sponsorBilling({ name: ' Hill  Road Mall Ltd ', address: '', tin: 'c0012345678' })).toEqual({ billing: { name: 'Hill Road Mall Ltd', address: null, tin: 'C0012345678' }, problems: [] })
    expect(sponsorBilling({ name: '', tin: 'x!' }).problems.map(p => p.field)).toEqual(['name', 'tin'])
  })
  it('a purchase order is a number, not somebody\'s', () => {
    expect([' PO 12/7 ', '', null, 'ring 024 777 0001 2', '<b>', 'x'.repeat(41)].map(cleanPo)).toEqual(['PO 12/7', null, null, false, false, false])
  })
})

describe('sponsors\' money by month', () => {
  const inv = (issuedOn: string, taxesPesewas = 0) => ({ issuedOn, totalPesewas: 50000, taxesPesewas })
  const rows = [
    { off: false, onDate: '2027-03-13', fundsPesewas: 50000, receivedOn: '2027-04-02', invoice: inv('2027-02-28', 8000) },
    { off: false, onDate: '2027-03-20', fundsPesewas: 20000, receivedOn: null, invoice: null },
    { off: false, onDate: '2027-04-10', fundsPesewas: 30000, receivedOn: '2027-04-01', invoice: null },
    { off: false, onDate: '2027-04-11', fundsPesewas: 0, receivedOn: null, invoice: null },
    { off: true, onDate: '2027-04-12', fundsPesewas: 70000, receivedOn: null, invoice: null }
  ]
  it('each amount is in the month it happened; a gift in kind and a hunt called off in none; money with no invoice says so', () => {
    expect(sponsorMonths(rows)).toEqual([
      { month: '2027-04', agreedPesewas: 30000, invoicedPesewas: 0, arrivedPesewas: 80000, uninvoicedPesewas: 30000, taxesPesewas: 8000 },
      { month: '2027-03', agreedPesewas: 70000, invoicedPesewas: 0, arrivedPesewas: 0, uninvoicedPesewas: 0, taxesPesewas: 0 },
      { month: '2027-02', agreedPesewas: 0, invoicedPesewas: 50000, arrivedPesewas: 0, uninvoicedPesewas: 0, taxesPesewas: 0 }
    ])
    expect(sponsorMonths([])).toEqual([])
  })
  it('copies into a sheet, in cedis', () => {
    expect(sponsorMonthsText(sponsorMonths(rows)).split('\n')).toEqual(['Month\tAgreed\tInvoiced\tArrived\tOf it, not invoiced\tTaxes in the rest', '2027-04\t300.00\t0.00\t800.00\t300.00\t80.00', '2027-03\t700.00\t0.00\t0.00\t0.00\t0.00', '2027-02\t0.00\t500.00\t0.00\t0.00\t0.00'])
  })
})
