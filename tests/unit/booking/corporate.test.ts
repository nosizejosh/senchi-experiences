import { describe, expect, it } from 'vitest'
import { pieces, lastCardDay, accountProblems, belowFloor, cardOn, cardPrefill, cardProblems, daysInclusive, floorPrice, invoiceKey, invoiceLines, invoiceNumber, invoicePaid, keptAt, invoiceEmail, shareInvoice, shareNote, tidyAccount, wrap, INVOICE_RE, PO_RE } from '../../../layers/booking/shared/utils/corporate'
import { DEFAULT_TAX_SETTINGS, taxesFor, type TaxSettings } from '../../../layers/catalogue/shared/utils/tax'
import { PDF_LINE } from '../../../layers/booking/shared/utils/payouts'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

const on = (): TaxSettings => {
  const s = structuredClone(DEFAULT_TAX_SETTINGS)
  for (const k of ['vat', 'nhil', 'getfund', 'tourism'] as const) s.lines[k].on = true
  s.vatNumber = 'C0012345678'
  return s
}

describe('company details (D223)', () => {
  it('are tidied: trimmed, empty as nothing, the TIN in capitals without spaces, the email in lower case', () => {
    expect(tidyAccount({ name: '  Acme   Ghana Ltd ', address: ' ', tin: 'c001 234 5678', billingEmail: ' HR@Acme.com.gh ', notes: '' }))
      .toEqual({ name: 'Acme Ghana Ltd', address: null, tin: 'C0012345678', billingEmail: 'hr@acme.com.gh', notes: null, active: true, defaultAllowancePesewas: null })
  })
  it('need a name, a TIN of capitals, digits and dashes, and an email that looks like one', () => {
    expect(accountProblems(tidyAccount({ name: 'Acme Ghana Ltd', tin: 'C0012345678' }))).toEqual([])
    expect(accountProblems(tidyAccount({ name: 'A' })).map(p => p.field)).toEqual(['name'])
    expect(accountProblems(tidyAccount({ name: 'Acme', tin: 'C00/1', billingEmail: 'not an email' })).map(p => p.field)).toEqual(['tin', 'billingEmail'])
  })
})

describe('rate cards (D223)', () => {
  const p = (productId: string, unitPricePesewas: number) => ({ productId, unitPricePesewas })
  it('run a year at most, inclusive, a leap year\'s 366 days too', () => {
    expect(daysInclusive('2027-01-01', '2027-12-31')).toBe(365)
    expect([lastCardDay('2027-01-01'), lastCardDay('2028-01-01'), lastCardDay('2027-03-15'), lastCardDay('2028-02-29'), lastCardDay('2027-02-28')]).toEqual(['2027-12-31', '2028-12-31', '2028-03-14', '2029-02-28', '2028-02-27'])
    expect(cardProblems({ validFrom: '2027-01-01', validTo: '2027-12-31', prices: [p('a', 100)] }, [])).toEqual([])
    expect(cardProblems({ validFrom: '2028-01-01', validTo: '2028-12-31', prices: [p('a', 100)] }, [])).toEqual([])
    expect(cardProblems({ validFrom: '2027-01-01', validTo: '2028-01-01', prices: [p('a', 100)] }, []).map(x => x.field)).toEqual(['validTo'])
  })
  it('refuse bad dates, an end before the start, no prices, a product twice and a price of nothing', () => {
    expect(cardProblems({ validFrom: '2027-02-30', validTo: '2027-03-01', prices: [p('a', 100)] }, []).map(x => x.field)).toEqual(['validFrom'])
    expect(cardProblems({ validFrom: '2027-03-01', validTo: '2027-02-01', prices: [p('a', 100)] }, []).map(x => x.field)).toEqual(['validTo'])
    expect(cardProblems({ validFrom: '2027-01-01', validTo: '2027-06-30', prices: [] }, []).map(x => x.field)).toEqual(['prices'])
    expect(cardProblems({ validFrom: '2027-01-01', validTo: '2027-06-30', prices: [p('a', 100), p('a', 200)] }, []).map(x => x.message)).toEqual(['Each product once'])
    expect(cardProblems({ validFrom: '2027-01-01', validTo: '2027-06-30', prices: [p('a', 0)] }, []).map(x => x.field)).toEqual(['prices'])
  })
  it('never overlap another card of the company, touching ends included; a card may overlap itself when changed', () => {
    const others = [{ id: 'x', validFrom: '2027-01-01', validTo: '2027-12-31' }]
    expect(cardProblems({ validFrom: '2027-12-31', validTo: '2028-06-30', prices: [p('a', 100)] }, others)[0]?.message).toMatch(/overlaps the card from 2027-01-01 to 2027-12-31/)
    expect(cardProblems({ validFrom: '2028-01-01', validTo: '2028-06-30', prices: [p('a', 100)] }, others)).toEqual([])
    expect(cardProblems({ validFrom: '2027-02-01', validTo: '2027-12-31', prices: [p('a', 100)] }, others, 'x')).toEqual([])
  })
  it('find the card in force on a day', () => {
    const cards = [{ id: 'a', validFrom: '2027-01-01', validTo: '2027-12-31' }, { id: 'b', validFrom: '2028-01-01', validTo: '2028-12-31' }]
    expect(cardOn(cards, '2027-12-31')?.id).toBe('a')
    expect(cardOn(cards, '2028-01-01')?.id).toBe('b')
    expect(cardOn(cards, '2026-12-31')).toBeNull()
  })
  it('start a stop at the last quote, else the card price for its units (a draft stop\'s own), else the catalogue\'s', () => {
    const card = { unitPesewas: 10000, units: 20 }
    expect(cardPrefill({ amountPesewas: 90000, units: 10, unitPricePesewas: 12000 }, card)).toBe(90000)
    expect(cardPrefill({ amountPesewas: null, units: 10, unitPricePesewas: 12000 }, card)).toBe(100000)
    expect(cardPrefill({ amountPesewas: null, units: null, unitPricePesewas: null }, card)).toBe(200000)
    expect(cardPrefill({ amountPesewas: null, units: 10, unitPricePesewas: 12000 }, undefined)).toBe(120000)
    expect(cardPrefill({ amountPesewas: null, units: null, unitPricePesewas: 12000 }, { unitPesewas: 10000, units: null })).toBeNull()
  })
})

describe('a card price\'s floor (D223)', () => {
  // A partner paid GH₵100 a person: the guest price is GH₵118 (15% markup, grossed up for the fee, to the cedi)
  const off = { partnerPesewas: 10000, taxes: [] }
  const taxed = { partnerPesewas: 10000, taxes: taxesFor('experience', on()) }
  it('is the lowest whole cedi where we keep at least nothing after the partner and Paystack\'s fee', () => {
    expect(floorPrice(off)).toBe(10200)
    expect(keptAt(10200, off)).toBeGreaterThanOrEqual(0)
    expect(keptAt(10100, off)).toBeLessThan(0)
  })
  it('rises with taxes on, since prices include them', () => {
    const f = floorPrice(taxed)
    expect(f).toBe(12400)
    expect(keptAt(f, taxed)).toBeGreaterThanOrEqual(0)
    expect(keptAt(f - 100, taxed)).toBeLessThan(0)
  })
  it('is GH₵1 for the host\'s own product, which pays no partner', () => {
    expect(floorPrice({ partnerPesewas: 0, taxes: [] })).toBe(100)
  })
  it('names each price below it, with the lowest that loses nothing', () => {
    const floors = new Map([['a', { name: 'Cruise', floor: off }], ['b', { name: 'Lunch', floor: { partnerPesewas: 5000, taxes: [] } }]])
    expect(belowFloor([{ productId: 'a', unitPricePesewas: 10100 }, { productId: 'b', unitPricePesewas: 6000 }], floors)).toEqual([{ productId: 'a', name: 'Cruise', minPesewas: 10200 }])
    // Pesewas under the whole cedi the page shows are refused too, though they'd lose nothing: page and server agree
    expect(keptAt(10199, off)).toBeGreaterThanOrEqual(0)
    expect(belowFloor([{ productId: 'a', unitPricePesewas: 10199 }], floors)).toHaveLength(1)
  })
})

describe('invoices (D224)', () => {
  const content = {
    seller: { name: '82Brands', tin: 'C0012345678' },
    buyer: { name: 'Acme Ghana Ltd', address: '12 Ring Road\nAccra', tin: 'C0098765432' },
    po: 'PO-7781',
    booking: { code: 'SNCH-7KQ2MD', occasion: 'Team day-out', date: '2027-03-12', nights: null, guests: 20 },
    lines: [
      { label: 'Group transfer', date: '2027-03-12', units: 1, unitLabel: '1 coach', amountPesewas: 300000, netPesewas: 300000, taxes: [] },
      { label: 'Dodi cruise', date: '2027-03-12', units: 20, unitLabel: '20 people', amountPesewas: 400000, netPesewas: 400000, taxes: [] }
    ],
    discountPesewas: 0,
    totalPesewas: 700000,
    netPesewas: 700000,
    taxes: [],
    depositPesewas: 350000,
    balancePesewas: 350000,
    balanceDueDate: '2027-03-05',
    payBy: '2027-02-20',
    terms: 'Team quote: 50% to book, the balance 7 days before.'
  }
  it('are numbered INV-<year>-<4 digits> in one series, going past 9999 without breaking', () => {
    expect(invoiceNumber(2027, 1)).toBe('INV-2027-0001')
    expect(invoiceNumber(2027, 12345)).toBe('INV-2027-12345')
    expect(INVOICE_RE.test('INV-2027-0001') && INVOICE_RE.test('INV-2027-12345') && !INVOICE_RE.test('INV-27-1')).toBe(true)
  })
  it('take a purchase-order number of letters, digits, spaces and / . _ # -', () => {
    expect(PO_RE.test('PO 2027/114-A')).toBe(true)
    expect(PO_RE.test('<script>')).toBe(false)
  })
  it('read paid, part paid or unpaid from what the booking received, never stored', () => {
    expect(invoicePaid('issued', 700000, 0)).toEqual({ state: 'unpaid', leftPesewas: 700000 })
    expect(invoicePaid('issued', 700000, 350000)).toEqual({ state: 'part', leftPesewas: 350000 })
    expect(invoicePaid('issued', 700000, 700000)).toEqual({ state: 'paid', leftPesewas: 0 })
    expect(invoicePaid('void', 700000, 0)).toEqual({ state: 'void', leftPesewas: 0 })
  })
  it('change their key only when what they say changes, not the seller line', () => {
    expect(invoiceKey({ ...content, seller: { name: 'Other', tin: null } })).toBe(invoiceKey(content))
    expect(invoiceKey({ ...content, totalPesewas: 650000 })).not.toBe(invoiceKey(content))
    expect(invoiceKey({ ...content, po: 'PO-7782' })).not.toBe(invoiceKey(content))
  })
  it('compare equal when read back from the database with its keys in another order', () => {
    const reordered = Object.fromEntries(Object.entries(content).reverse().map(([k, v]) => [k, v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v]))
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(content))
    expect(invoiceKey(reordered)).toBe(invoiceKey(content))
  })
  it('print who, what, the totals, the deposit and balance, what\'s left and the pay link, within the PDF\'s line', () => {
    const lines = invoiceLines({ number: 'INV-2027-0001', issuedOn: '2027-02-13', status: 'issued', content }, { state: 'part', receivedPesewas: 350000, leftPesewas: 350000 }, 'https://example.com/booking/SNCH-7KQ2MD?token=x')
    const text = lines.join('\n')
    expect(text).toContain('Invoice INV-2027-0001')
    // An order from the flat keeps who it is for on its line (#1012, D419); the column has room for the cars
    const car = invoiceLines({ number: 'INV-2027-0002', issuedOn: '2027-02-13', status: 'issued', content: { ...content, lines: [{ ...content.lines[0]!, label: 'Car back to Accra', units: 2, unitLabel: '2 cars for 5 people' }] } }, { state: 'part', receivedPesewas: 0, leftPesewas: 350000 }, 'https://example.com')
    expect(car.find(l => l.includes('Car back to Accra'))).toMatch(/ 2 cars +3,000\.00$/)
    expect(text).toContain('From: 82Brands, TIN C0012345678')
    expect(text).toContain('To:   Acme Ghana Ltd, TIN C0098765432')
    expect(text).toContain('      Accra')
    expect(text).toContain('Purchase order: PO-7781')
    expect(text).toMatch(/Balance, due by 2027-03-05 +3,500\.00/)
    expect(text).toContain('Left to pay: GHS 3,500.00.')
    expect(text).toContain('https://example.com/booking/SNCH-7KQ2MD?token=x')
    expect(text).toContain('Includes no taxes or levies.')
    expect(lines.every(l => l.length <= PDF_LINE)).toBe(true)
  })
  it('itemise each tax with the amount before taxes, and say VOID with what replaced it', () => {
    const taxed = { ...content, netPesewas: 559000, taxes: [{ label: 'VAT', rateBp: 1500, amountPesewas: 84000 }, { label: 'NHIL', rateBp: 250, amountPesewas: 14000 }] }
    const text = invoiceLines({ number: 'INV-2027-0001', issuedOn: '2027-02-13', status: 'void', voidReason: 'Replaced: the booking changed.', replacedBy: 'INV-2027-0002', content: taxed }, { state: 'void', receivedPesewas: 0, leftPesewas: 0 }).join('\n')
    expect(text).toMatch(/^VOID: Replaced: the booking changed\. Replaced by INV-2027-0002\./)
    expect(text).toMatch(/of which, before taxes +5,590\.00/)
    expect(text).toMatch(/VAT 15% +840\.00/)
    expect(text).toMatch(/NHIL 2\.5% +140\.00/)
    expect(text).toContain('This invoice is void.')
    expect(text).not.toContain('Pay by mobile money')
  })
  it('wrap long terms at the width, and cut a word longer than the width into whole pieces', () => {
    expect(wrap('one two three four', 9)).toEqual(['one two', 'three', 'four'])
    expect(wrap('ab abcdefghij', 4)).toEqual(['ab', 'abcd', 'efgh', 'ij'])
  })
  it('print production\'s whole pay link in pieces that join back to it, never shortened (fresh review)', () => {
    const link = `https://senchi-experiences-production.up.railway.app/booking/SNCH-7KQ2MD?token=${'x'.repeat(50)}`
    const lines = invoiceLines({ number: 'INV-2027-0001', issuedOn: '2027-02-13', status: 'issued', content }, { state: 'unpaid', receivedPesewas: 0, leftPesewas: 700000 }, link)
    const at = lines.indexOf('Pay by mobile money or card at:')
    expect(link.length).toBeGreaterThan(PDF_LINE)
    expect(lines.slice(at + 1, at + 1 + pieces(link).length).join('')).toBe(link)
    expect(lines.every(l => l.length <= PDF_LINE)).toBe(true)
  })
  it('wrap a long company name and address instead of cutting them', () => {
    const long = { ...content, buyer: { name: 'The Very Long Registered Name of a Company Limited by Guarantee and Its Subsidiaries in Ghana', address: 'Plot 12, Block C, the Long Industrial Area Road behind the Old Market, Tema Community 1, Greater Accra', tin: 'C0098765432' } }
    const text = invoiceLines({ number: 'INV-2027-0001', issuedOn: '2027-02-13', status: 'issued', content: long }, { state: 'unpaid', receivedPesewas: 0, leftPesewas: 700000 })
    expect(text.every(l => l.length <= PDF_LINE)).toBe(true)
    expect(text.join(' ').replace(/\s+/g, ' ')).toContain('Subsidiaries in Ghana, TIN C0098765432')
    expect(text.join(' ').replace(/\s+/g, ' ')).toContain('Tema Community 1, Greater Accra')
  })
  it('print no pay link and nothing left to pay once the booking has ended, and the closing line about taxes only with taxes', () => {
    const text = invoiceLines({ number: 'INV-2027-0001', issuedOn: '2027-02-13', status: 'issued', content }, invoicePaid('issued', 700000, 350000, true) as never, 'https://example.com/booking/X?token=y', true).join('\n')
    expect(text).toContain('This booking has ended: nothing more is due on it.')
    expect(text).not.toContain('Pay by mobile money')
    expect(text).not.toContain('Prices include taxes and levies')
    expect(invoicePaid('issued', 700000, 350000, true)).toEqual({ state: 'ended', leftPesewas: 0 })
  })
})

describe('a company and its team trips (#614, D253)', () => {
  it('a default allowance is GH₵1 to GH₵1,000,000, or none', () => {
    expect(accountProblems(tidyAccount({ name: 'Acme Ghana Ltd', defaultAllowancePesewas: 30000 }))).toEqual([])
    expect(accountProblems(tidyAccount({ name: 'Acme Ghana Ltd', defaultAllowancePesewas: null }))).toEqual([])
    expect(accountProblems(tidyAccount({ name: 'Acme Ghana Ltd', defaultAllowancePesewas: 99 })).map(p => p.field)).toEqual(['defaultAllowancePesewas'])
    expect(accountProblems(tidyAccount({ name: 'Acme Ghana Ltd', defaultAllowancePesewas: 100_000_001 })).map(p => p.field)).toEqual(['defaultAllowancePesewas'])
    expect(accountProblems(tidyAccount({ name: 'Acme Ghana Ltd', defaultAllowancePesewas: 300.5 })).map(p => p.field)).toEqual(['defaultAllowancePesewas'])
  })

  it('the company\'s share is invoiced as its allowances and, apart, what is beyond them, adding up exactly', () => {
    // A trip of GH₵1,233 for 3 with VAT 15% and a levy 2.5% in it; the company pays GH₵1,011: GH₵900 of allowances and GH₵111 beyond
    const taxes = [{ label: 'VAT', rateBp: 1500, amountPesewas: 16083 }, { label: 'NHIL', rateBp: 250, amountPesewas: 2680 }]
    const r = shareInvoice({ sharePesewas: 101100, totalPesewas: 123300, taxes, allowancesPesewas: 90000, allowancePesewas: 30000, people: 3, date: '2027-02-06' })
    expect(r.totalPesewas).toBe(101100)
    expect(r.lines.map(l => [l.label, l.amountPesewas, l.units])).toEqual([['Team allowances, GHS 300.00 each', 90000, 3], ['Beyond the allowances', 11100, null]])
    // Each tax in proportion to the share
    expect(r.taxes.map(t => t.amountPesewas)).toEqual([13187, 2197])
    // The lines' taxes add up to the share's, and each line's net and taxes add up to its amount
    for (const [n, t] of r.taxes.entries()) expect(r.lines.reduce((x, l) => x + l.taxes[n]!.amountPesewas, 0)).toBe(t.amountPesewas)
    for (const l of r.lines) expect(l.netPesewas + l.taxes.reduce((x, t) => x + t.amountPesewas, 0)).toBe(l.amountPesewas)
    expect(r.netPesewas + r.taxes.reduce((x, t) => x + t.amountPesewas, 0)).toBe(101100)
  })

  it('a share within the allowances has one line; with no taxes, the lines carry none', () => {
    const r = shareInvoice({ sharePesewas: 60000, totalPesewas: 90000, taxes: [], allowancesPesewas: 90000, allowancePesewas: 30000, people: 3, date: '2027-02-06' })
    expect(r.lines).toEqual([{ label: 'Team allowances, GHS 300.00 each', units: 3, unitLabel: '3 people', amountPesewas: 60000, date: '2027-02-06', netPesewas: 60000, taxes: [] }])
    expect(r.netPesewas).toBe(60000)
  })

  it('the PDF of a share says whose share it is and that team members\' extras are not on it', () => {
    const content = {
      seller: { name: '82Brands', tin: null }, buyer: { name: 'Acme Ghana Ltd', address: null, tin: 'C0012345678' }, po: null,
      booking: { code: 'SNCH-TEAM01', occasion: 'Team day-out', date: '2027-02-06', nights: null, guests: 3 },
      ...shareInvoice({ sharePesewas: 101100, totalPesewas: 123300, taxes: [], allowancesPesewas: 90000, allowancePesewas: 30000, people: 3, date: '2027-02-06' }),
      discountPesewas: 0, depositPesewas: null, balancePesewas: null, balanceDueDate: null, payBy: null, terms: null, note: shareNote('Acme Ghana Ltd')
    }
    const text = invoiceLines({ number: 'INV-2026-0009', issuedOn: '2026-12-19', status: 'issued', content }, { state: 'unpaid', receivedPesewas: 0, leftPesewas: 101100 }).join('\n')
    expect(text).toContain('Acme Ghana Ltd\'s share of the team\'s trip.')
    expect(text).toContain('not on this invoice.')
    expect(text).toContain('Team allowances, GHS 300.00 each')
    expect(text).toMatch(/Beyond the allowances\s+111\.00/)
    expect(text).toContain('Due in full.')
    expect(text.split('\n').every(l => l.length <= PDF_LINE)).toBe(true)
  })
})

describe('emailing an invoice (#584, D255)', () => {
  const base = { number: 'INV-2027-0001', company: 'Acme Ghana Ltd', seller: '82Brands', brand: BRAND, code: 'SNCH-TEAM01', occasion: 'Team day-out', date: '2027-01-28', totalPesewas: 1_584_000, leftPesewas: 792_000, dueOn: null, link: 'https://example.test/booking/SNCH-TEAM01?token=abc' }
  it('names the invoice, the booking, the total and what is left, with the pay link', () => {
    const m = invoiceEmail(base)
    expect(m.subject).toBe('Invoice INV-2027-0001 for SNCH-TEAM01 from 82Brands')
    expect(m.text).toContain('Hello Acme Ghana Ltd,')
    expect(m.text).toContain('Attached is invoice INV-2027-0001 for booking SNCH-TEAM01: Team day-out on 2027-01-28.')
    expect(m.text).toContain('Total: GH₵15,840.00.')
    expect(m.text).toContain('Left to pay: GH₵7,920.00.')
    expect(m.text).toContain('Pay by mobile money or card: https://example.test/booking/SNCH-TEAM01?token=abc')
  })
  it('on credit says the day it is due; paid, no link', () => {
    expect(invoiceEmail({ ...base, dueOn: '2027-02-27' }).text).toContain('Left to pay: GH₵7,920.00, due by 2027-02-27.')
    const paid = invoiceEmail({ ...base, leftPesewas: 0 }).text
    expect(paid).toContain('It is paid in full. Thank you.')
    expect(paid).not.toContain('Pay by mobile money')
  })
  it('the subject carries the booking code the outbox logs; neither part names the guest', () => {
    const m = invoiceEmail(base)
    expect(m.subject).toMatch(/SNCH-TEAM01/)
    // The email is built only from the invoice's own content, which never holds the guest (D224): there is no field to put one in
    expect(Object.keys(base).sort()).toEqual(['brand', 'code', 'company', 'date', 'dueOn', 'leftPesewas', 'link', 'number', 'occasion', 'seller', 'totalPesewas'])
  })
})
