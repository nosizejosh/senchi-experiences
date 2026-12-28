/**
 * The totals still to itemise (#568, D225): a short "includes" line for the
 * planner and a group's shares, a refund's part of the taxes, a gift card's
 * price split at the sale, and the card part left out of an affiliate's taxes.
 * Expected amounts were worked out with splitInclusive() at the D215 rates.
 */
import { describe, expect, it } from 'vitest'
import { cardSaleRates, cardSaleTaxes, sharesIncluded, DEFAULT_TAX_SETTINGS, guestTaxes, taxBreakdown, taxesPart, type TaxSettings } from '../../../layers/catalogue/shared/utils/tax'
import { taxesIncluded } from '../../../layers/catalogue/shared/utils/taxIncluded'
import { taxesLessCardPart } from '../../../layers/booking/shared/utils/codes'

const on = (): TaxSettings => {
  const s = structuredClone(DEFAULT_TAX_SETTINGS)
  for (const k of ['vat', 'nhil', 'getfund', 'tourism'] as const) s.lines[k].on = true
  s.vatNumber = 'C0012345678'
  return s
}
// GH₵500 of an experience: VAT 61.98, NHIL 10.33, GETFund 10.33, tourism levy 4.13 (tax-check's day)
const day = (s: TaxSettings) => guestTaxes(taxBreakdown([{ kind: 'experience', amountPesewas: 50000 }], 0, s), s.show)

describe('what a total or a share includes (#568)', () => {
  it('sums the lines guests see', () => {
    expect(taxesIncluded(day(on()))).toEqual({ pesewas: 8677 })
  })
  it('takes a share\'s part in proportion: GH₵200 of GH₵500', () => {
    expect(taxesIncluded(day(on()), { ofPesewas: 20000, totalPesewas: 50000 })).toEqual({ pesewas: 3471 })
  })
  it('shares out so the shares add up to the total\'s: two GH₵250 shares of 86.77 (fresh review)', () => {
    expect(sharesIncluded(8677, [25000, 25000], 50000)).toEqual([4339, 4338])
    expect(sharesIncluded(8677, [10000, 20000, 20000], 50000)).toEqual([1735, 3471, 3471])
    expect(sharesIncluded(8677, [10000], 50000)).toEqual([1735])
  })
  it('names no amount when a tax isn\'t itemised for guests, and nothing when there are no taxes', () => {
    const s = on()
    s.show.lines.tourism = false
    expect(taxesIncluded(day(s))).toEqual({ pesewas: null })
    expect(taxesIncluded(day(DEFAULT_TAX_SETTINGS))).toBeNull()
    expect(taxesIncluded(day(on()), { ofPesewas: 100, totalPesewas: null })).toBeNull()
  })
})

describe('a refund\'s part of the taxes (#568)', () => {
  it('scales each line by the refund\'s part of the total: GH₵250 of GH₵500', () => {
    expect(taxesPart(day(on()), 25000, 50000)?.lines.map(l => l.amountPesewas)).toEqual([3099, 517, 517, 207])
  })
  it('never more than the whole, and nothing without taxes or a total', () => {
    expect(taxesPart(day(on()), 90000, 50000)?.lines.map(l => l.amountPesewas)).toEqual([6198, 1033, 1033, 413])
    expect(taxesPart(day(DEFAULT_TAX_SETTINGS), 100, 50000)).toBeNull()
    expect(taxesPart(day(on()), 100, null)).toBeNull()
  })
})

describe('a gift card taxed at the sale (#568, D215)', () => {
  it('gives the page rates, not the settings, and nothing while cards are taxed when spent', () => {
    expect(cardSaleRates(on())).toBeNull()
    const s = on()
    s.giftCards.taxAt = 'sale'
    expect(cardSaleRates(s)).toEqual({ shown: [{ key: 'vat', label: 'VAT', rateBp: 1500 }, { key: 'nhil', label: 'NHIL', rateBp: 250 }, { key: 'getfund', label: 'GETFund levy', rateBp: 250 }, { key: 'tourism', label: 'Tourism levy', rateBp: 100 }], otherRateBp: 0 })
  })
  it('never names a tax hidden from guests: only its rate, in the rest (fresh review)', () => {
    const s = on()
    s.giftCards.taxAt = 'sale'
    s.show.lines.tourism = false
    expect(cardSaleRates(s)).toEqual({ shown: [{ key: 'vat', label: 'VAT', rateBp: 1500 }, { key: 'nhil', label: 'NHIL', rateBp: 250 }, { key: 'getfund', label: 'GETFund levy', rateBp: 250 }], otherRateBp: 100 })
    s.show.breakdown = false
    expect(cardSaleRates(s)).toEqual({ shown: [], otherRateBp: 2100 })
  })
  it('splits a card\'s price on the page exactly as the server splits it at issue, hidden taxes too', () => {
    for (const hide of [null, 'tourism', 'breakdown', 'kind'] as const) {
      const s = on()
      s.giftCards.taxAt = 'sale'
      if (hide === 'tourism') s.show.lines.tourism = false
      if (hide === 'breakdown') s.show.breakdown = false
      if (hide === 'kind') s.show.kinds.experience = false
      for (const amount of [50000, 123456, 1]) {
        expect(cardSaleTaxes(amount, cardSaleRates(s)), `${hide} ${amount}`).toEqual(guestTaxes(taxBreakdown([{ kind: 'experience', amountPesewas: amount }], 0, s), s.show))
      }
    }
  })
})

describe('the card part of an affiliate\'s taxes (#568, D215)', () => {
  it('leaves out the part paid by cards taxed at their sale, rounded down', () => {
    expect(taxesLessCardPart([8677, 1000], 20000, 50000)).toEqual([5206, 600])
    expect(taxesLessCardPart([8677], 0, 50000)).toEqual([8677])
    expect(taxesLessCardPart([8677], 60000, 50000)).toEqual([0])
  })
})
