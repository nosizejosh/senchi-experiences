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
  it('sees another picture under the same words, the same pictures in another order, and new words (#744)', () => {
    const [a, b, c] = ['a', 'b', 'c'].map(n => ({ src: `https://x.com/${n}.jpg`, alt: 'The ridge at sunrise' }))
    const had = { ...walk, photos: [a!, b!] }
    for (const photos of [[a!, c!], [b!, a!], [a!], [a!, { ...b!, alt: 'Breakfast' }]]) expect(listingChanges(had, { ...walk, photos }).map(x => x.key)).toEqual(['photos'])
    expect(listingChanges(had, { ...walk, photos: [{ ...a!, credit: 'Ato' }, b!] })).toEqual([])
    expect(listingChanges(walk, { ...walk, photos: [a!] })).toEqual([{ key: 'photos', label: 'Photos', from: 'None', to: '1. The ridge at sunrise' }])
  })
})

it('asks what each photo shows, and never for a photo (#744)', () => {
  expect(listingProblems({ ...walk, photos: [{ src: 'x', alt: 'The ridge' }, { src: 'y', alt: ' ' }] }, 'new')).toEqual([{ field: 'photos', message: 'Say what each photo shows.' }])
  expect(listingProblems({ ...walk, photos: undefined }, 'change')).toEqual([])
})

it('says when a new one runs, and never on a change', () => {
  expect(listingRows(walk, 'new').find(r => r.key === 'days')?.value).toBe('Weekends at 06:00, 8 places each time')
  // Priced by the group, a place is a group: 2 groups of 8, never 8 of them by mistake
  expect(listingRows({ ...walk, priceBasis: 'group', places: 2 }, 'new').find(r => r.key === 'days')?.value).toBe('Weekends at 06:00, 2 groups each time')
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
