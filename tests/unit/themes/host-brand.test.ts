/**
 * The host brand add-on's rules (#142, D38, D304): what may be saved and go
 * live, which pages a brand touches, and the invoice's figures.
 */
import { describe, expect, it } from 'vitest'
import {
  BRAND_INVOICE_RE,
  BRAND_START,
  brandContrast,
  brandInvoiceLines,
  brandInvoiceNumber,
  brandInvoiceProblems,
  brandProblems,
  tidyBrand
} from '../../../layers/themes/shared/utils/hostBrand'
import { brandStyle } from '../../../layers/themes/shared/utils/hostBrandStyle'
import { storefrontKey } from '../../../layers/themes/shared/utils/storefront'

const fields = (b: object) => brandProblems(tidyBrand({ ...BRAND_START, ...b })).map(p => p.field)

describe('a host\'s brand', () => {
  it('starts from a look that can be saved', () => {
    expect(fields({})).toEqual([])
  })

  it('tidies spaces, capitals and empties', () => {
    expect(tidyBrand({ ...BRAND_START, accent: ' #1f4e79 ', logoUrl: '  ', billingName: ' Senchi  ', billingTin: ' c0012345678 ' }))
      .toMatchObject({ accent: '#1F4E79', logoUrl: null, billingName: 'Senchi', billingTin: 'C0012345678' })
  })

  it('refuses colours that fail 4.5:1, as text on the accent or as the accent on white', () => {
    expect(fields({ accent: '#FFD400', accentInk: '#FFFFFF' })).toEqual(['accentInk', 'accent'])
    // Black on yellow reads, but yellow links on white don't
    expect(fields({ accent: '#FFD400', accentInk: '#000000' })).toEqual(['accent'])
    expect(brandContrast('#1F4E79', '#FFFFFF').onAccent).toBeGreaterThanOrEqual(4.5)
    expect(brandContrast('#1F4E79', '#FFFFFF').accentAsText).toBeGreaterThanOrEqual(4.5)
  })

  it('takes only hex colours, listed fonts and corners', () => {
    expect(fields({ accent: 'red' })).toEqual(['accent'])
    expect(fields({ accentInk: '#fff;}' })).toEqual(['accentInk'])
    expect(fields({ headingFont: 'Comic Sans' })).toEqual(['headingFont'])
    expect(fields({ radius: '40px' })).toEqual(['radius'])
  })

  it.each(['https://cdn.example.com/logo.svg', '/media/senchi/logo.png'])('takes the logo %s', (logoUrl) => {
    expect(fields({ logoUrl })).toEqual([])
  })

  it.each(['http://example.com/a.png', 'javascript:alert(1)', 'data:image/svg+xml,x', 'blob:https://x/1', '/media/../secret', '//evil.example/a.png'])('refuses the logo %s', (logoUrl) => {
    expect(fields({ logoUrl })).toEqual(['logoUrl'])
  })
})

describe('what a brand changes on screen', () => {
  it('colours the main buttons and keeps the design system\'s corner steps', () => {
    const style = brandStyle({ accent: '#1F4E79', accentInk: '#FFFFFF', headingFont: 'Fraunces', radius: '0.25rem' })
    expect(style).toContain('--ds-primary: #1F4E79')
    expect(style).toContain('--ds-on-primary: #FFFFFF')
    expect(style).toContain('--ds-primary-hover: #1B456A')
    expect(style).toContain('--ds-radius-l: calc(0.25rem * 1.5)')
    expect(style).not.toMatch(/focus|success|warning|space/)
  })

  it('takes no value that could break out of the style', () => {
    expect(brandStyle({ accent: 'red; background: url(x)', accentInk: '#FFFFFF', headingFont: 'Fraunces', radius: '1px;}' })).not.toContain('url(')
  })
})

describe('which pages a brand is listed for', () => {
  it.each([
    ['/experiences/island-cruise', 'p:island-cruise'],
    ['/stays/senchi-f2?date=2027-03-01', 'p:senchi-f2'],
    ['/lake-day-out/', 'o:lake-day-out'],
    ['/partners/senchi', 'h:senchi']
  ])('%s', (path, key) => {
    expect(storefrontKey(path)).toBe(key)
  })

  it.each(['/', '/plan/lake-day-out', '/admin/senchi/home', '/b/ABC123', '/experiences'])('%s gets none unless an occasion has its name', (path) => {
    expect(storefrontKey(path)).toBe(path === '/experiences' ? 'o:experiences' : null)
  })
})

describe('the invoice for the add-on', () => {
  const ok = { amountPesewas: 50_000, from: '2027-01-01', to: '2027-12-31' }

  it('numbers its own series', () => {
    expect(brandInvoiceNumber(2027, 3)).toBe('BRD-2027-0003')
    expect(BRAND_INVOICE_RE.test('BRD-2027-0003')).toBe(true)
    expect(BRAND_INVOICE_RE.test('INV-2027-0003')).toBe(false)
  })

  it('takes a year, and no more', () => {
    expect(brandInvoiceProblems(ok)).toEqual([])
    expect(brandInvoiceProblems({ ...ok, from: '2028-01-01', to: '2028-12-31' })).toEqual([])
    expect(brandInvoiceProblems({ ...ok, to: '2028-01-02' }).map(p => p.field)).toEqual(['to'])
    expect(brandInvoiceProblems({ ...ok, to: '2026-12-31' }).map(p => p.field)).toEqual(['to'])
    expect(brandInvoiceProblems({ ...ok, to: '2027-02-30' }).map(p => p.field)).toEqual(['to'])
  })

  it('takes a whole number of pesewas from GH₵1', () => {
    for (const amountPesewas of [0, 99, 100.5, 100_000_001]) expect(brandInvoiceProblems({ ...ok, amountPesewas }).map(p => p.field)).toEqual(['amountPesewas'])
  })

  it('lays out the total, its taxes and how to pay', () => {
    const content = { seller: { name: '82Brands', tin: null }, buyer: { name: 'Senchi Retreat', address: 'Senchi', tin: null }, po: 'PO-7', from: ok.from, to: ok.to, totalPesewas: 50_000, netPesewas: 50_000, taxes: [] }
    const text = brandInvoiceLines({ number: 'BRD-2027-0001', issuedOn: '2027-01-01', status: 'issued', paidOn: null, voidReason: null, content }).join('\n')
    expect(text).toContain('Invoice BRD-2027-0001')
    expect(text).toMatch(/Total\s+500\.00/)
    expect(text).toContain('Purchase order: PO-7')
    expect(text).toContain('quote BRD-2027-0001.')
  })
})
