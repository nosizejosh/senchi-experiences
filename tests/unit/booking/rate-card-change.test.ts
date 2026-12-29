/** What counts as changing a company's agreed prices (#779, D380) */
import { describe, expect, it } from 'vitest'
import { cardChanges, type CardFacts, unitsMoved } from '../../../layers/booking/shared/utils/rateCardChange'

const card: CardFacts = { validFrom: '2027-01-01', validTo: '2027-12-31', prices: { a: { name: 'Volta cruise', basis: 'per_person', pesewas: 36_700 }, b: { name: 'Day pass', pesewas: 30_050 } } }

describe('a change of agreed prices (#779, D380)', () => {
  it('nothing, when only the note or a product\'s name differs', () => {
    expect(cardChanges(card, structuredClone(card))).toEqual([])
    expect(cardChanges(card, { ...card, prices: { ...card.prices, a: { name: 'Island cruise', basis: 'per_person', pesewas: 36_700 } } })).toEqual([])
  })

  it('a price, a product added or taken off, and the days, in words', () => {
    expect(cardChanges(card, { validFrom: '2027-01-01', validTo: '2027-06-30', prices: { a: { name: 'Volta cruise', basis: 'per_person', pesewas: 36_000 }, c: { name: 'Bus', basis: 'group', pesewas: 250_000 } } })).toEqual([
      { label: 'Days', before: '2027-01-01 to 2027-12-31', after: '2027-01-01 to 2027-06-30' },
      { label: 'Bus', before: 'none', after: 'GH₵2,500 a group' },
      { label: 'Day pass', before: 'GH₵300.50', after: 'none' },
      { label: 'Volta cruise', before: 'GH₵367 a person', after: 'GH₵360 a person' }
    ])
  })

  it('a new card is one, whatever is on it', () => {
    expect(cardChanges(null, card).map(c => [c.label, c.before, c.after])).toEqual([['New card', 'none', '2027-01-01 to 2027-12-31'], ['Day pass', 'none', 'GH₵300.50'], ['Volta cruise', 'none', 'GH₵367 a person']])
  })
})

describe('unitsMoved (#1003)', () => {
  const now = new Map([['bus', { name: 'The bus', priceBasis: 'per_person' }], ['walk', { name: 'The walk', priceBasis: 'per_person' }]])
  const none = new Set<string>()
  it('names each product no longer priced for what the page said', () => {
    expect(unitsMoved([{ productId: 'bus', priceBasis: 'group' }, { productId: 'walk', priceBasis: 'per_person' }], now, none)).toEqual({ missing: false, moved: ['The bus is now priced for a person, not a group.'] })
    expect(unitsMoved([{ productId: 'bus', priceBasis: 'group' }], now, new Set(['bus'])).moved).toHaveLength(1)
  })
  it('wants the unit of a product new to the card, not of one already on it', () => {
    expect(unitsMoved([{ productId: 'bus' }], now, none)).toEqual({ missing: true, moved: [] })
    expect(unitsMoved([{ productId: 'bus' }], now, new Set(['bus']))).toEqual({ missing: false, moved: [] })
  })
})
