import { describe, expect, it } from 'vitest'
import { DEFAULT_TAX_SETTINGS, guestTaxes, percentOf, splitInclusive, taxBreakdown, taxDiff, taxesFor, taxProblems, taxWithDefaults, withholdingOn, type TaxSettings } from '../../../layers/catalogue/shared/utils/tax'

const on = (): TaxSettings => {
  const s = structuredClone(DEFAULT_TAX_SETTINGS)
  for (const k of ['vat', 'nhil', 'getfund', 'tourism'] as const) s.lines[k].on = true
  s.vatNumber = 'C0012345678'
  return s
}

describe('tax settings (D191, D192)', () => {
  it('start at today\'s Ghana rates, all off, and can be saved as they are', () => {
    const d = DEFAULT_TAX_SETTINGS
    expect([d.lines.vat.rateBp, d.lines.nhil.rateBp, d.lines.getfund.rateBp, d.lines.tourism.rateBp]).toEqual([1500, 250, 250, 100])
    expect(Object.values(d.lines).every(l => !l.on) && !d.withholding.on).toBe(true)
    expect([d.withholding.servicesBp, d.withholding.goodsBp, d.withholding.worksBp, d.withholding.individualsBp, d.withholding.thresholdPesewas]).toEqual([750, 300, 500, 750, 200000])
    expect(taxProblems(d)).toEqual([])
  })
  it('refuse a rate over 50%, a tax total over 50%, VAT without a number, an unknown kind and part cedis', () => {
    const s = on()
    s.lines.vat.rateBp = 6000
    expect(taxProblems(s).map(p => p.field)).toContain('lines.vat.rateBp')
    const t = on()
    t.vatNumber = ''
    expect(taxProblems(t).map(p => p.field)).toContain('vatNumber')
    const u = on()
    u.lines.vat.kinds = ['boat' as never]
    u.withholding.thresholdPesewas = 200050
    expect(taxProblems(u).map(p => p.field)).toEqual(expect.arrayContaining(['lines.vat.kinds', 'withholding.thresholdPesewas']))
    const v = on()
    v.lines.vat.rateBp = 4900
    expect(taxProblems(v).map(p => p.field)).toContain('lines')
  })
  it('keep only known settings and list what changed', () => {
    const s = taxWithDefaults({ lines: { vat: { on: true, sneaky: 1 } }, other: 1 })
    expect(s.lines.vat.on).toBe(true)
    expect(s.lines.vat.rateBp).toBe(1500)
    expect('sneaky' in s.lines.vat).toBe(false)
    expect(taxDiff(DEFAULT_TAX_SETTINGS, s)).toEqual([{ field: 'lines.vat.on', before: false, after: true }])
  })
})

describe('splitting a price that includes taxes (D191)', () => {
  it('VAT, NHIL and GETFund on the same base: GH₵600 is GH₵500 and GH₵100 of taxes', () => {
    const s = on()
    s.lines.tourism.on = false
    const r = splitInclusive(60000, taxesFor('experience', s))
    expect(r.netPesewas).toBe(50000)
    expect(r.taxes.map(t => [t.key, t.amountPesewas])).toEqual([['vat', 7500], ['nhil', 1250], ['getfund', 1250]])
  })
  it('with the tourism levy the parts still add up to the price', () => {
    const r = splitInclusive(60000, taxesFor('stay_night', on()))
    expect(r.taxes.map(t => t.amountPesewas)).toEqual([7438, 1240, 1240, 496])
    expect(r.netPesewas + r.taxes.reduce((n, t) => n + t.amountPesewas, 0)).toBe(60000)
  })
  it('a kind a tax doesn\'t cover carries none: transfers pay no tourism levy at first', () => {
    expect(taxesFor('transfer', on()).map(t => t.key)).toEqual(['vat', 'nhil', 'getfund'])
    expect(taxesFor('transfer', DEFAULT_TAX_SETTINGS)).toEqual([])
  })
  it('money off comes off first, shared by the lines, then each line is taxed by its kind', () => {
    const s = on()
    const b = taxBreakdown([{ kind: 'stay_night', amountPesewas: 75000 }, { kind: 'transfer', amountPesewas: 25000 }, { kind: 'meal', amountPesewas: null }], 10000, s)
    expect(b.totalPesewas).toBe(90000)
    expect(b.lines.map(l => [l.index, l.grossPesewas])).toEqual([[0, 67500], [1, 22500]])
    expect(b.netPesewas + b.taxes.reduce((n, t) => n + t.amountPesewas, 0)).toBe(90000)
    expect(b.taxes.find(t => t.key === 'tourism')!.amountPesewas).toBe(558)
  })
  it('with every tax off the breakdown is just the total', () => {
    const b = taxBreakdown([{ kind: 'experience', amountPesewas: 50000 }], 0, DEFAULT_TAX_SETTINGS)
    expect(b).toMatchObject({ totalPesewas: 50000, netPesewas: 50000, taxes: [] })
  })
})

describe('what guests see (D191)', () => {
  const b = taxBreakdown([{ kind: 'stay_night', amountPesewas: 60000 }, { kind: 'transfer', amountPesewas: 12000 }], 0, on())
  it('every tax, summed, while everything is shown', () => {
    const g = guestTaxes(b, on().show)!
    expect(g.more).toBe(false)
    expect(g.lines.map(l => l.label)).toEqual(['VAT', 'NHIL', 'GETFund levy', 'Tourism levy'])
    expect(g.lines.reduce((n, l) => n + l.amountPesewas, 0)).toBe(b.taxes.reduce((n, t) => n + t.amountPesewas, 0))
  })
  it('a hidden tax or kind becomes "includes taxes and levies"; a hidden breakdown shows no lines', () => {
    const show = structuredClone(on().show)
    show.lines.tourism = false
    show.kinds.transfer = false
    const g = guestTaxes(b, show)!
    expect(g.more).toBe(true)
    expect(g.lines.map(l => l.label)).toEqual(['VAT', 'NHIL', 'GETFund levy'])
    expect(g.lines[0]!.amountPesewas).toBe(b.lines[0]!.taxes[0]!.amountPesewas)
    expect(guestTaxes(b, { ...show, breakdown: false })).toEqual({ lines: [], more: true })
    expect(guestTaxes(taxBreakdown([{ kind: 'meal', amountPesewas: 100 }], 0, DEFAULT_TAX_SETTINGS), show)).toBeNull()
  })
  it('writes rates plainly', () => expect([percentOf(1500), percentOf(250), percentOf(100), percentOf(1000)]).toEqual(['15%', '2.5%', '1%', '10%']))
})

describe('withholding (D192)', () => {
  const w = { ...DEFAULT_TAX_SETTINGS.withholding, on: true, partners: { '11111111-1111-1111-1111-111111111111': 'goods' as const, '22222222-2222-2222-2222-222222222222': 'exempt' as const } }
  it('takes the payee\'s rate once the year passes GH₵2,000, rounded down', () => {
    expect(withholdingOn(150000, { partnerId: '33333333-3333-3333-3333-333333333333' }, 0, w)).toEqual({ kind: 'services', rateBp: 0, withheldPesewas: 0, paidPesewas: 150000 })
    expect(withholdingOn(150000, { partnerId: '33333333-3333-3333-3333-333333333333' }, 100000, w)).toEqual({ kind: 'services', rateBp: 750, withheldPesewas: 11250, paidPesewas: 138750 })
    expect(withholdingOn(250000, { partnerId: '11111111-1111-1111-1111-111111111111' }, 0, w).withheldPesewas).toBe(7500)
    expect(withholdingOn(250000, { partnerId: '22222222-2222-2222-2222-222222222222' }, 0, w).withheldPesewas).toBe(0)
    expect(withholdingOn(250001, { individual: true }, 0, w).withheldPesewas).toBe(18750)
  })
  it('withholds nothing while it is off', () => {
    expect(withholdingOn(900000, { individual: true }, 900000, DEFAULT_TAX_SETTINGS.withholding).withheldPesewas).toBe(0)
  })
})
