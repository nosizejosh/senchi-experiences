import { describe, expect, it } from 'vitest'
import { canEditListing, EMPTY_LISTING, listingChanges, listingProblems, listingRows, listingSlug, LISTING_WORDS, partnersChanges, type ListingDetails, type ListingStatus } from '../../../layers/catalogue/shared/utils/partnerListing'

// #138, D292: what a guide, cook or maker writes about one experience
const walk: ListingDetails = { ...EMPTY_LISTING, name: 'Ridge walk', description: 'Walk up to the ridge with me for the sunrise.', pricePesewas: 20_000, meetingPoint: 'The lorry park', durationMinutes: 150, minGuests: 2, maxGuests: 8, days: [6, 0], times: ['06:00'], places: 8 }

describe('what is missing', () => {
  it('nothing, in a finished one', () => {
    expect(listingProblems(walk, 'new')).toEqual([])
  })
  it('every empty answer, in the form\'s order', () => {
    expect(listingProblems(EMPTY_LISTING, 'new').map(p => p.field)).toEqual(['name', 'description', 'meetingPoint', 'durationMinutes', 'pricePesewas', 'maxGuests', 'days', 'times', 'places'])
  })
  it('asks a change for no days or times: the host keeps those', () => {
    expect(listingProblems({ ...walk, days: [], times: [], places: null }, 'change')).toEqual([])
  })
  it('a free one has no price, and the most guests can\'t be below the fewest', () => {
    expect(listingProblems({ ...walk, pricePesewas: 0 }, 'new').map(p => p.field)).toEqual(['pricePesewas'])
    expect(listingProblems({ ...walk, minGuests: 9 }, 'new').map(p => p.message)).toEqual(['The most guests is below the fewest.'])
  })
})

describe('a change', () => {
  it('lists only what differs, in words', () => {
    expect(listingChanges(walk, { ...walk, pricePesewas: 25_000, minGuests: 1 })).toEqual([
      { key: 'pricePesewas', label: 'Their price', from: 'GH₵200 per person', to: 'GH₵250 per person' },
      { key: 'maxGuests', label: 'Group size', from: '2 to 8', to: '1 to 8' }
    ])
  })
  it('leaves out what the host changed while it waited', () => {
    const host = { ...walk, description: 'The host tidied these words.' }
    expect(partnersChanges(walk, host, { ...walk, pricePesewas: 25_000 }).map(c => c.key)).toEqual(['pricePesewas'])
  })
  it('and what the host has already made the same', () => {
    expect(partnersChanges(walk, { ...walk, pricePesewas: 25_000 }, { ...walk, pricePesewas: 25_000 })).toEqual([])
  })
  it('notices another photo under the same words', () => {
    const photo = (src: string) => ({ ...walk, photos: [{ src, alt: 'The ridge' }] })
    expect(listingChanges(photo('https://a.example/1'), photo('https://a.example/2')).map(c => c.key)).toEqual(['photos'])
  })
})

it('says when a new one runs, and never on a change', () => {
  expect(listingRows(walk, 'new').find(r => r.key === 'days')?.value).toBe('Weekends at 06:00, 8 places each time')
  expect(listingRows(walk, 'change').some(r => r.key === 'days')).toBe(false)
})

it('gives a new product an address of its own', () => {
  expect(listingSlug('Ama\'s Cafés & Kitchen!', [])).toBe('ama-s-cafes-kitchen')
  expect(listingSlug('Ridge walk', ['ridge-walk', 'ridge-walk-2'])).toBe('ridge-walk-3')
  expect(listingSlug('ɛ', [])).toBe('experience')
})

it('is written only before it is sent, or once it is sent back', () => {
  expect((Object.keys(LISTING_WORDS) as ListingStatus[]).filter(canEditListing)).toEqual(['draft', 'changes'])
})
