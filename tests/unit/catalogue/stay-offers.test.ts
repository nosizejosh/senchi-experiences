import { describe, expect, it } from 'vitest'
import { quoteDay, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'
import { roomName } from '../../../layers/catalogue/shared/utils/stayNights'
import { nightOffers, rangeOffer } from '../../../layers/catalogue/shared/utils/stayOffers'

/* The lowest price a night and a range, from the quote engine (#827, D352) */
const every = (over: object = {}) => ({ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: ['14:00'], capacityPerSlot: 1, validFrom: '2026-01-01', validTo: null, ...over })
const stay = (over: Partial<QuoteStop>): QuoteStop => ({ product: 'x', label: 'X', priceBasis: 'night', guestPricePesewas: 70400, minGuests: 1, maxGuests: 2, bookingMode: 'instant', rules: [every()], exceptions: [], ...over })
const flat = stay({ product: 'f2', rates: { weekendNights: [5, 6], weekendPricePesewas: 88000, peakPricePesewas: 111500, peakDates: [{ from: '2027-03-26', to: '2027-03-28', name: 'Easter' }], peakMinNights: 2 } })
const room = stay({ product: 'room', guestPricePesewas: 76300, bookingMode: 'on_request', rules: [] })

describe('nightOffers', () => {
  it('the cheapest stay each night: the flat on a weekday, the room at the weekend', () => {
    const n = nightOffers([flat, room], { from: '2027-01-07', to: '2027-01-08', guests: 2 })
    expect(n).toEqual([{ date: '2027-01-07', free: true, pricePesewas: 70400, minNights: 1 }, { date: '2027-01-08', free: true, pricePesewas: 76300, minNights: 1 }])
  })
  it('one stay at Easter: its peak price and name, and the nights it asks for, though one night alone is too short', () => {
    expect(nightOffers([flat], { from: '2027-03-26', to: '2027-03-26', guests: 2 })).toEqual([{ date: '2027-03-26', free: true, pricePesewas: 111500, minNights: 2, peakMin: 'Easter', peak: 'Easter' }])
  })
  it('says why: taken, closed, or too small whatever the night', () => {
    expect(nightOffers([{ ...flat, taken: { '2027-01-07': 1 } }], { from: '2027-01-07', to: '2027-01-07', guests: 2 })[0]).toMatchObject({ free: false, why: 'taken', pricePesewas: null })
    expect(nightOffers([{ ...flat, exceptions: [{ onDate: '2027-01-07', closed: true, capacity: null }] }], { from: '2027-01-07', to: '2027-01-07', guests: 2 })[0]).toMatchObject({ free: false, why: 'closed' })
    expect(nightOffers([flat], { from: '2027-01-07', to: '2027-01-07', guests: 4 })[0]).toMatchObject({ free: false, why: 'small' })
  })
})

/* F5's two rooms, and F5 itself (#867, D376): one place, the rooms parts of the whole */
describe('rooms put together when no one stay fits the group', () => {
  const garden = stay({ product: 'f5a', label: 'F5a', guestPricePesewas: 60000, maxGuests: 2 })
  const deck = stay({ product: 'f5b', label: 'F5b', guestPricePesewas: 90000, maxGuests: 4, rates: { weekendNights: [5, 6], weekendPricePesewas: 100000, peakPricePesewas: null, peakDates: [], peakMinNights: null } })
  const whole = stay({ product: 'f5', label: 'F5', guestPricePesewas: 130000, maxGuests: 6 })
  const places = new Map([['f5', { together: 'senchi', partOf: null }], ['f5a', { together: 'senchi', partOf: 'f5' }], ['f5b', { together: 'senchi', partOf: 'f5' }], ['f2', { together: 'senchi', partOf: null }], ['room', { together: null, partOf: null }]])
  // Thursday 7 January 2027, and the Friday after it at F5b's weekend rate
  const r = { date: '2027-01-07', nights: 2 }

  it('with the whole off sale, five are priced in its two rooms, by the quote engine, and named', () => {
    const got = rangeOffer([garden, deck], r, 5, { places })
    expect(got).toEqual({ ...r, free: true, pricePesewas: 2 * 60000 + 90000 + 100000, rooms: 2, sleeps: 6, together: [{ slug: 'f5a', name: 'F5a', rooms: 1 }, { slug: 'f5b', name: 'F5b', rooms: 1 }] })
    const q = quoteDay([{ ...garden, guests: 1 }, { ...deck, guests: 4 }], { ...r, guests: 5, depositPercent: 100 })
    expect(got.pricePesewas).toBe(q.totalPesewas)
  })
  it('one stay that fits comes first, even when rooms would cost less', () => {
    expect(rangeOffer([garden, deck, { ...whole, guestPricePesewas: 500000 }], r, 5, { places })).toMatchObject({ pricePesewas: 1000000 })
    expect(rangeOffer([garden, deck, whole], r, 5, { places }).together).toBeUndefined()
  })
  it('the cheapest rooms that sleep everyone, never the whole with its own part', () => {
    // Seven: F5 with F2 (8 beds) costs less than F5b with F2 and F5a; F5 with F5a, its own part, isn't a choice
    const got = rangeOffer([garden, deck, whole, flat], { date: '2027-01-05', nights: 1 }, 7, { places })
    expect(got.together!.map(t => t.slug).sort()).toEqual(['f2', 'f5'])
    expect(got.pricePesewas).toBe(130000 + 70400)
  })
  it('the calendar shows those nights at that price', () => {
    expect(nightOffers([garden, deck], { from: '2027-01-07', to: '2027-01-08', guests: 5, places })).toEqual([{ date: '2027-01-07', free: true, pricePesewas: 150000, minNights: 1 }, { date: '2027-01-08', free: true, pricePesewas: 160000, minNights: 1 }])
  })
  it('one of them sold: taken, not too small; and too many of you even for all of them: too small', () => {
    const sold = [garden, { ...deck, taken: { '2027-01-08': 1 } }]
    expect(rangeOffer(sold, r, 5, { places })).toMatchObject({ free: false, why: 'taken' })
    expect(nightOffers(sold, { from: '2027-01-08', to: '2027-01-08', guests: 5, places })[0]).toMatchObject({ free: false, why: 'taken' })
    expect(rangeOffer([garden, deck], r, 7, { places })).toMatchObject({ free: false, why: 'small' })
  })
  it('one of them takes more nights: says how many', () => {
    expect(rangeOffer([garden, { ...deck, minNights: 3 }], r, 5, { places })).toEqual({ ...r, free: false, pricePesewas: null, why: 'too_short', minNights: 3 })
    expect(nightOffers([garden, { ...deck, minNights: 3 }], { from: '2027-01-07', to: '2027-01-07', guests: 5, places })[0]).toMatchObject({ free: true, minNights: 3 })
  })
  it('the calendar takes the fewest nights anything free asks: rooms together, though F5 whole asks for three', () => {
    const long = { ...whole, minNights: 3 }
    expect(rangeOffer([garden, deck, long], r, 5, { places }).together).toHaveLength(2)
    expect(nightOffers([garden, deck, long], { from: '2027-01-07', to: '2027-01-07', guests: 5, places })[0]).toMatchObject({ free: true, pricePesewas: 130000, minNights: 1 })
    // The cheapest rooms ask for three, others for one
    const other = { ...deck, product: 'f2', label: 'F2 big', guestPricePesewas: 95000 }
    expect(nightOffers([garden, { ...deck, minNights: 3 }, other], { from: '2027-01-07', to: '2027-01-07', guests: 5, places })[0]).toMatchObject({ free: true, pricePesewas: 150000, minNights: 1 })
    // Both too short: the fewest of either
    expect(rangeOffer([{ ...garden, minNights: 4 }, deck, long], r, 5, { places })).toMatchObject({ why: 'too_short', minNights: 3 })
  })
  it('a room of theirs closed: not open; one sold when F5 is closed to sell them, or when one takes more nights: taken', () => {
    const shut = [{ onDate: '2027-01-07', closed: true, capacity: null }]
    const sold = { '2027-01-07': 1 }
    expect(rangeOffer([{ ...garden, exceptions: shut }, deck], r, 5, { places })).toMatchObject({ free: false, why: 'closed' })
    expect(nightOffers([{ ...garden, exceptions: shut }, deck], { from: '2027-01-07', to: '2027-01-07', guests: 5, places })[0]).toMatchObject({ free: false, why: 'closed' })
    expect(rangeOffer([garden, { ...deck, taken: sold }, { ...whole, exceptions: shut }], r, 5, { places })).toMatchObject({ free: false, why: 'taken' })
    expect(rangeOffer([garden, { ...deck, minNights: 3, taken: sold }], r, 5, { places })).toMatchObject({ free: false, why: 'taken' })
  })
  it('several of one room are counted, and one that confirms on request is said', () => {
    const twins = stay({ product: 'f5a', label: 'Twin', guestPricePesewas: 60000, maxGuests: 2, rules: [every({ capacityPerSlot: 2 })] })
    const got = rangeOffer([twins, { ...deck, maxGuests: 3, bookingMode: 'on_request' }], { date: '2027-01-05', nights: 1 }, 7, { places })
    expect(got).toMatchObject({ rooms: 3, onRequest: true, together: [{ name: 'Twin', rooms: 2 }, { name: 'F5b', rooms: 1 }] })
    expect(got.together!.map(roomName)).toEqual(['2 × Twin', 'F5b'])
  })
  it('a calendar with nothing changing works the rooms out once', () => {
    const tried = new Map()
    nightOffers([garden, { ...deck, rates: undefined }], { from: '2027-01-01', to: '2027-02-28', guests: 5, places, tried })
    expect(tried.size).toBe(1)
  })
  it('rooms of two places, or that nobody said go together, are never put together', () => {
    expect(rangeOffer([garden, deck], r, 5, { places: new Map([['f5a', { together: 'a:x', partOf: null }], ['f5b', { together: 'b:x', partOf: null }]]) })).toMatchObject({ why: 'small' })
    expect(rangeOffer([garden, deck], r, 5)).toMatchObject({ free: false, why: 'small' })
  })
})

describe('children, and every stay asked about is for adults only (#866, D375)', () => {
  it('says that, not that nothing is open', () => {
    expect(nightOffers([], { from: '2027-01-07', to: '2027-01-07', guests: 3, none: 'adults' })).toEqual([{ date: '2027-01-07', free: false, pricePesewas: null, why: 'adults', minNights: 1 }])
    expect(rangeOffer([], { date: '2027-01-07', nights: 2 }, 3, { none: 'adults' })).toEqual({ date: '2027-01-07', nights: 2, free: false, pricePesewas: null, why: 'adults' })
    expect(rangeOffer([], { date: '2027-01-07', nights: 2 }, 3)).toMatchObject({ why: 'closed' })
  })
})

describe('rangeOffer', () => {
  it('is one stay for every night, not the sum of each night\'s cheapest', () => {
    const r = { date: '2027-01-07', nights: 2 }
    // Night by night it would be 70400 + 76300; the room for both is 152600, the flat 158400
    expect(rangeOffer([flat, room], r, 2)).toEqual({ ...r, free: true, pricePesewas: 152600 })
    expect(rangeOffer([flat, room], r, 2).pricePesewas).toBe(Math.min(...[flat, room].map(s => quoteDay([s], { ...r, guests: 2, depositPercent: 100 }).lines[0]!.amountPesewas!)))
  })
  it('a stay free one night of two isn\'t free for the range', () => {
    expect(rangeOffer([{ ...flat, taken: { '2027-01-08': 1 } }], { date: '2027-01-07', nights: 2 }, 2)).toMatchObject({ free: false, why: 'taken', pricePesewas: null })
  })
  it('says the rooms when it takes more than one, and what they sleep', () => {
    expect(rangeOffer([room], { date: '2027-01-01', nights: 2 }, 4)).toEqual({ date: '2027-01-01', nights: 2, free: true, pricePesewas: 305200, rooms: 2, sleeps: 4 })
  })
  it('too short says the nights it needs', () => {
    expect(rangeOffer([flat], { date: '2027-03-26', nights: 1 }, 2)).toMatchObject({ free: false, why: 'too_short', minNights: 2 })
  })
})

describe('nothing on sale', () => {
  it('is an answer, not a price still to come', () => {
    expect(rangeOffer([], { date: '2027-03-05', nights: 2 }, 2)).toEqual({ date: '2027-03-05', nights: 2, pricePesewas: null, free: false, why: 'closed' })
    expect(nightOffers([], { from: '2027-03-05', to: '2027-03-05', guests: 2 })).toEqual([{ date: '2027-03-05', free: false, pricePesewas: null, why: 'closed', minNights: 1 }])
  })
})
