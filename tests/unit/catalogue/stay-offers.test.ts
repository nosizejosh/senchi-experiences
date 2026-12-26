import { describe, expect, it } from 'vitest'
import { quoteDay, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'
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

describe('children, and every stay asked about is for adults only (#866, D375)', () => {
  it('says that, not that nothing is open', () => {
    expect(nightOffers([], { from: '2027-01-07', to: '2027-01-07', guests: 3, none: 'adults' })).toEqual([{ date: '2027-01-07', free: false, pricePesewas: null, why: 'adults', minNights: 1 }])
    expect(rangeOffer([], { date: '2027-01-07', nights: 2 }, 3, 'adults')).toEqual({ date: '2027-01-07', nights: 2, free: false, pricePesewas: null, why: 'adults' })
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
