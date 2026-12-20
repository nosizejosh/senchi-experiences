import { describe, expect, it } from 'vitest'
import { quoteDay, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'
import { allocate, bookingCode, freeSpace, holdNeeds, isBookingCode, lineStatus, overHoldCap, startingStatus, type LockedSlot } from '../../../layers/booking/shared/utils/holds'
import { BOOKING_DEFAULTS } from '../../../layers/booking/shared/utils/bookingRules'

const everyDay = (startTimes: string[], capacity = 10) => [{ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes, capacityPerSlot: capacity, validFrom: '2026-01-01', validTo: null }]
const cruise: QuoteStop = { product: 'cruise', label: 'Cruise', priceBasis: 'per_person', guestPricePesewas: 41100, minGuests: 1, maxGuests: null, bookingMode: 'instant', rules: everyDay(['10:00', '14:00']), exceptions: [] }
const lunch: QuoteStop = { product: 'lunch', label: 'Lunch', priceBasis: 'per_person', guestPricePesewas: 15000, minGuests: 1, maxGuests: null, bookingMode: 'on_request', rules: [], exceptions: [] }
const flat: QuoteStop = { product: 'flat', label: 'F2', priceBasis: 'night', guestPricePesewas: 60000, minGuests: 1, maxGuests: 2, bookingMode: 'instant', rules: everyDay([], 1), exceptions: [] }
const boat: QuoteStop = { product: 'boat', label: 'Boat', priceBasis: 'group', guestPricePesewas: 200000, minGuests: 1, maxGuests: 6, bookingMode: 'instant', rules: everyDay(['09:00']), exceptions: [] }

const base = { date: '2027-03-06', depositPercent: 30, balanceDaysBefore: 7, today: '2027-01-10' }
const slotRow = (over: Partial<LockedSlot>): LockedSlot => ({ id: 's1', productId: 'p-cruise', onDate: '2027-03-06', startTime: '10:00', capacity: 10, booked: 0, closed: false, heldLive: 0, ...over })

describe('holdNeeds (#35)', () => {
  it('holds people on a departure, and nothing for a stop with no schedule', () => {
    const q = quoteDay([cruise, lunch], { ...base, guests: 4 })
    const needs = holdNeeds(q, [cruise, lunch], new Set(['cruise']), { cruise: '14:00' })
    expect(needs).toEqual([{ line: 0, product: 'cruise', dates: ['2027-03-06'], startTime: '14:00', quantity: 4 }])
  })

  it('leaves the departure open when there are several and none was picked, or an unknown one was', () => {
    const q = quoteDay([cruise], { ...base, guests: 2 })
    expect(holdNeeds(q, [cruise], new Set(['cruise']))[0]!.startTime).toBeNull()
    expect(holdNeeds(q, [cruise], new Set(['cruise']), { cruise: '18:00' })[0]!.startTime).toBeNull()
  })

  it('holds rooms on every night of a stay, from its own day to the day you leave', () => {
    const q = quoteDay([flat], { ...base, guests: 3, nights: 2 })
    expect(holdNeeds(q, [flat], new Set(['flat']))).toEqual([{ line: 0, product: 'flat', dates: ['2027-03-06', '2027-03-07'], startTime: '', quantity: 2 }])
  })

  it('holds a stay\'s nights at its check-in time when the rule gives one', () => {
    const checkIn = { ...flat, rules: everyDay(['14:00'], 1) }
    const q = quoteDay([checkIn], { ...base, guests: 2, nights: 1 })
    expect(holdNeeds(q, [checkIn], new Set(['flat']))[0]!.startTime).toBe('14:00')
  })

  it('holds groups, not people, for a group price', () => {
    const q = quoteDay([boat], { ...base, guests: 8 })
    expect(holdNeeds(q, [boat], new Set(['boat']))[0]!.quantity).toBe(2)
  })
})

describe('allocate (#35)', () => {
  const ids = new Map([['cruise', 'p-cruise']])
  it('places a need on its slot when there is room', () => {
    const r = allocate([{ line: 0, product: 'cruise', dates: ['2027-03-06'], startTime: '10:00', quantity: 4 }], ids, [slotRow({ heldLive: 6 })])
    expect(r).toEqual({ ok: true, holds: [{ line: 0, slotId: 's1', quantity: 4, startTime: '10:00' }] })
  })

  it('refuses when booked plus live holds leave too little, or the slot is closed', () => {
    const need = [{ line: 0, product: 'cruise', dates: ['2027-03-06'], startTime: '10:00', quantity: 4 }]
    expect(allocate(need, ids, [slotRow({ booked: 3, heldLive: 4 })])).toEqual({ ok: false, full: ['cruise'] })
    expect(allocate(need, ids, [slotRow({ closed: true })])).toEqual({ ok: false, full: ['cruise'] })
    expect(allocate(need, ids, [])).toEqual({ ok: false, full: ['cruise'] })
  })

  it('takes the earliest departure with room when none was picked', () => {
    const r = allocate([{ line: 0, product: 'cruise', dates: ['2027-03-06'], startTime: null, quantity: 3 }], ids, [
      slotRow({ id: 'late', startTime: '14:00' }),
      slotRow({ id: 'early', startTime: '10:00', heldLive: 8 })
    ])
    expect(r).toEqual({ ok: true, holds: [{ line: 0, slotId: 'late', quantity: 3, startTime: '14:00' }] })
  })

  it('needs every night of a stay free', () => {
    const fid = new Map([['flat', 'p-flat']])
    const nights = [slotRow({ id: 'n1', productId: 'p-flat', startTime: '', capacity: 1 }), slotRow({ id: 'n2', productId: 'p-flat', onDate: '2027-03-07', startTime: '', capacity: 1, booked: 1 })]
    expect(allocate([{ line: 0, product: 'flat', dates: ['2027-03-06', '2027-03-07'], startTime: '', quantity: 1 }], fid, nights)).toEqual({ ok: false, full: ['flat'] })
  })

  it('free space never goes below zero', () => {
    expect(freeSpace({ capacity: 2, booked: 3, heldLive: 0, closed: false })).toBe(0)
  })
})

describe('starting status and line status (#35)', () => {
  it('waits for payment when every stop is priced, and asks for a quote otherwise', () => {
    expect(startingStatus({ totalPesewas: 100, guests: 2 }, 'instant', 10)).toBe('awaiting_payment')
    expect(startingStatus({ totalPesewas: null, guests: 2 }, 'instant', 10)).toBe('requested')
    expect(startingStatus({ totalPesewas: 100, guests: 2 }, 'quote', 10)).toBe('requested')
  })

  it('groups above 10 ask for a quote, whatever the occasion (D5, D81)', () => {
    expect(startingStatus({ totalPesewas: 100, guests: 10 }, 'instant', 10)).toBe('awaiting_payment')
    expect(startingStatus({ totalPesewas: 100, guests: 11 }, 'instant', 10)).toBe('requested')
    // A host-priced size from System → Bookings (#657): 20 books straight away up to 20
    expect(startingStatus({ totalPesewas: 100, guests: 20 }, 'instant', 20)).toBe('awaiting_payment')
    expect(startingStatus({ totalPesewas: 100, guests: 3 }, 'instant', 2)).toBe('requested')
  })

  it('marks lines held, requested or waiting for a price', () => {
    expect(lineStatus({ amountPesewas: 100, availability: 'open' }, 'instant')).toBe('held')
    expect(lineStatus({ amountPesewas: 100, availability: 'on_request' }, 'instant')).toBe('requested')
    expect(lineStatus({ amountPesewas: 100, availability: 'on_request' }, 'on_request')).toBe('requested')
    expect(lineStatus({ amountPesewas: null, availability: 'open' }, 'instant')).toBe('to_price')
  })
})

describe('booking codes', () => {
  it('reads aloud: no 0, O, 1 or I, and checks its own shape', () => {
    const code = bookingCode(new Uint8Array([0, 8, 13, 24, 31, 255]))
    expect(code).toBe('SNCH-AJP299')
    expect(isBookingCode(code)).toBe(true)
    expect(isBookingCode('SNCH-0OI1AA')).toBe(false)
  })
})

describe('live holds per product per contact (#496, D230)', () => {
  const need = (product: string, dates = ['2027-03-13']) => ({ line: 0, product, dates, startTime: '10:00', quantity: 2 })
  it('three bookings waiting to be paid on a product are the most one contact may hold, by default (System → Bookings, #657)', () => {
    expect(BOOKING_DEFAULTS.holdsPerContact).toBe(3)
    expect(overHoldCap([need('cruise')], { cruise: 2 }, 3)).toEqual([])
    expect(overHoldCap([need('cruise')], { cruise: 3 }, 3)).toEqual(['cruise'])
  })
  it('a different cap counts the same way (#657)', () => {
    expect(overHoldCap([need('cruise')], { cruise: 1 }, 1)).toEqual(['cruise'])
    expect(overHoldCap([need('cruise')], { cruise: 4 }, 5)).toEqual([])
  })
  it('only the products this booking holds count, each once', () => {
    expect(overHoldCap([need('cruise'), need('lodge', ['2027-03-13', '2027-03-14'])], { lodge: 3, gorge: 9 }, 3)).toEqual(['lodge'])
    expect(overHoldCap([need('lodge'), need('lodge')], { lodge: 3 }, 3)).toEqual(['lodge'])
    expect(overHoldCap([], { cruise: 9 }, 3)).toEqual([])
  })
})
