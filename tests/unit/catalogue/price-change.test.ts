import { describe, expect, it } from 'vitest'
import { priceChanges, priceInputsChanged, pricesToExplain, type PriceFacts } from '../../../layers/catalogue/shared/utils/priceChange'

/** Changing a product's price asks for a reason and two-step sign-in (#710, D326) */
const p: PriceFacts = {
  status: 'published', netRatePesewas: 30_000, publicPricePesewas: null, markupPercent: 15, priceBasis: 'per_person', weekendRatePesewas: null, peakRatePesewas: null, weekendNights: [5, 6], peakDates: [],
  guestPricePesewas: 35_200, weekendGuestPricePesewas: null, peakGuestPricePesewas: null
}

describe('what counts as a price change', () => {
  it('says each part that changed in words', () => {
    expect(priceChanges(p, { ...p, netRatePesewas: 35_000, guestPricePesewas: 41_100 })).toEqual([
      { field: 'netRatePesewas', label: 'Partner\'s net rate', before: 'GH₵300', after: 'GH₵350' },
      { field: 'guestPricePesewas', label: 'Guest price', before: 'GH₵352', after: 'GH₵411' }
    ])
  })

  it.each([
    ['the markup', { markupPercent: 20 }],
    ['what it is per', { priceBasis: 'group' }],
    ['a rate taken off', { netRatePesewas: null }],
    ['a weekend rate added', { weekendRatePesewas: 40_000 }],
    ['a public price', { publicPricePesewas: 50_000 }],
    ['priced by the trip (#1121)', { tripPriced: true }]
  ])('%s counts', (_label, change) => {
    expect(pricesToExplain(p, { ...p, ...change })).not.toEqual([])
    expect(priceInputsChanged(p, { ...p, ...change })).toBe(true)
  })

  it('nights and dates count only while there is a rate for them', () => {
    expect(pricesToExplain(p, { ...p, weekendNights: [4, 5] })).toEqual([])
    expect(pricesToExplain(p, { ...p, peakDates: [{ from: '2027-04-02', to: '2027-04-05', name: 'Easter' }] })).toEqual([])
    const stay = { ...p, priceBasis: 'night', weekendRatePesewas: 40_000, weekendGuestPricePesewas: 47_000 }
    expect(pricesToExplain(stay, { ...stay, weekendNights: [4, 5] }).map(c => [c.before, c.after])).toEqual([['Fri, Sat', 'Thu, Fri']])
    expect(pricesToExplain(stay, { ...stay, weekendNights: [6, 5] })).toEqual([])
  })

  it('the same rate at a new Paystack fee is a change, but not of what a person set', () => {
    const moved = { ...p, guestPricePesewas: 35_600 }
    expect(priceInputsChanged(p, moved)).toBe(false)
    expect(pricesToExplain(p, moved)).toHaveLength(1)
  })

  it('a draft\'s first price needs no reason; its second does, and so does any price once it was on sale', () => {
    const draft = { ...p, status: 'draft', netRatePesewas: null, guestPricePesewas: null }
    expect(pricesToExplain(draft, p)).toEqual([])
    expect(pricesToExplain({ ...p, status: 'draft' }, { ...p, netRatePesewas: 31_000 })).not.toEqual([])
    expect(pricesToExplain({ ...draft, status: 'unpublished' }, p)).not.toEqual([])
  })

  it('a draft on a company\'s card: a new unit asks why though it has no price; nothing else does (#920, D411)', () => {
    const draft = { ...p, status: 'draft', priceBasis: 'group', netRatePesewas: null, guestPricePesewas: null }
    const unit = { ...draft, priceBasis: 'per_person' }
    expect(pricesToExplain(draft, unit)).toEqual([])
    expect(pricesToExplain(draft, unit, true)).toEqual([{ field: 'priceBasis', label: 'Priced', before: 'per group', after: 'per person' }])
    expect(pricesToExplain(draft, { ...draft, netRatePesewas: 30_000, guestPricePesewas: 35_200 }, true)).toEqual([])
  })
})
