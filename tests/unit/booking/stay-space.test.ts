import { describe, expect, it } from 'vitest'
import { emptySpace, spaceKey, takeNights, takenByNight, takenOn, type StaySpace } from '../../../layers/booking/shared/utils/staySpace'
import { allocate, type LockedSlot } from '../../../layers/booking/shared/utils/holds'
import { quoteDay, roomsFree, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'

/* F5 is sold whole, or as F5a and F5b (#274, D63, D281) */
const FRI = '2027-03-12'
const SAT = '2027-03-13'
const SUN = '2027-03-14'
const suite = (taken: Record<string, number> = {}): StaySpace => ({
  kin: new Map([['f5', { whole: null, parts: ['f5a', 'f5b'] }], ['f5a', { whole: 'f5', parts: [] }], ['f5b', { whole: 'f5', parts: [] }], ['f4', { whole: null, parts: [] }]]),
  taken: new Map(Object.entries(taken))
})
const on = (s: StaySpace, date = FRI) => ['f5', 'f5a', 'f5b', 'f4'].map(id => takenOn(s, id, date))

describe('a whole and its parts share a space (#274)', () => {
  it('selling the whole takes both parts, and nothing else', () => {
    expect(on(suite({ [spaceKey('f5', FRI)]: 1 }))).toEqual([1, 1, 1, 0])
  })
  it('selling one part takes the whole, not the other part', () => {
    expect(on(suite({ [spaceKey('f5a', FRI)]: 1 }))).toEqual([1, 1, 0, 0])
    expect(on(suite({ [spaceKey('f5b', FRI)]: 1 }))).toEqual([1, 0, 1, 0])
  })
  it('selling both parts takes the whole once', () => {
    expect(on(suite({ [spaceKey('f5a', FRI)]: 1, [spaceKey('f5b', FRI)]: 1 }))).toEqual([1, 1, 1, 0])
  })
  it('only the nights sold', () => {
    const s = takeNights(suite(), 'f5a', [FRI, SAT], 1)
    expect(on(s, SAT)).toEqual([1, 1, 0, 0])
    expect(on(s, SUN)).toEqual([0, 0, 0, 0])
    expect(takenByNight(s, 'f5', [FRI, SAT, SUN])).toEqual({ [FRI]: 1, [SAT]: 1 })
  })
  it('with three suites, a whole needs one of every part: two garden rooms and one deck room sold leave one whole', () => {
    const s = suite({ [spaceKey('f5a', FRI)]: 2, [spaceKey('f5b', FRI)]: 1 })
    expect(3 - takenOn(s, 'f5', FRI)).toBe(1)
    expect(3 - takenOn(s, 'f5a', FRI)).toBe(1)
    expect(3 - takenOn(s, 'f5b', FRI)).toBe(2)
  })
  it('counts on a copy: the space read stays as it was', () => {
    const s = suite()
    takeNights(s, 'f5', [FRI], 1)
    expect(s.taken.size).toBe(0)
  })
  it('a stay not read has nothing taken', () => {
    expect(takenOn(emptySpace(), 'f5', FRI)).toBe(0)
  })
})

describe('placing a booking on shared rooms (#274)', () => {
  const row = (productId: string, onDate = FRI, over: Partial<LockedSlot> = {}): LockedSlot => ({ id: `${productId}-${onDate}`, productId, onDate, startTime: '14:00', capacity: 1, booked: 0, closed: false, heldLive: 0, ...over })
  const slots = ['f4', 'f5', 'f5a', 'f5b'].map(p => row(p))
  const ids = new Map(['f4', 'f5', 'f5a', 'f5b'].map(p => [p, p]))
  const need = (...products: string[]) => products.map((product, line) => ({ line, product, dates: [FRI], startTime: '14:00', quantity: 1 }))

  it('one booking can hold both parts, or the whole with F4, never the whole with a part', () => {
    expect(allocate(need('f5a', 'f5b'), ids, slots, suite()).ok).toBe(true)
    expect(allocate(need('f5', 'f4'), ids, slots, suite()).ok).toBe(true)
    expect(allocate(need('f5', 'f5a'), ids, slots, suite())).toEqual({ ok: false, full: ['f5a'] })
    expect(allocate(need('f5b', 'f5'), ids, slots, suite())).toEqual({ ok: false, full: ['f5'] })
  })
  it('refuses the whole when a part is sold, though the whole\'s own slot is free', () => {
    expect(allocate(need('f5'), ids, slots, suite({ [spaceKey('f5b', FRI)]: 1 }))).toEqual({ ok: false, full: ['f5'] })
  })
  it('a closed part is off sale alone and leaves the whole on sale', () => {
    const shut = slots.map(s => s.productId === 'f5a' ? { ...s, closed: true } : s)
    expect(allocate(need('f5a'), ids, shut, suite()).ok).toBe(false)
    expect(allocate(need('f5'), ids, shut, suite()).ok).toBe(true)
  })
})

describe('a sold night reads as full (#274)', () => {
  const stop = (taken?: Record<string, number>, capacity = 1): QuoteStop => ({ product: 'f5', label: 'F5', priceBasis: 'night', guestPricePesewas: 100_00, minGuests: 1, maxGuests: 2, bookingMode: 'instant', rules: [{ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: ['14:00'], capacityPerSlot: capacity, validFrom: '2026-01-01', validTo: null }], exceptions: [], taken })
  const quote = (s: QuoteStop, date = FRI, nights = 2, guests = 2) => quoteDay([s], { date, guests, nights, depositPercent: 100 }).lines[0]!.availability

  it('any night of the stay, and only those', () => {
    expect(quote(stop())).toBe('open')
    expect(quote(stop({ [SAT]: 1 }))).toBe('full')
    expect(quote(stop({ [SUN]: 1 }))).toBe('open')
  })
  it('counts rooms: two of three sold leave one, enough for two people and not for four', () => {
    expect(quote(stop({ [FRI]: 2 }, 3))).toBe('open')
    expect(quote(stop({ [FRI]: 2 }, 3), FRI, 2, 4)).toBe('full')
    expect(roomsFree(stop({ [FRI]: 2 }, 3), FRI, 2)).toBe(1)
    expect(roomsFree(stop({ [FRI]: 1 }), FRI, 1)).toBe(0)
  })
})
