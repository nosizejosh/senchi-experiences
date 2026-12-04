/**
 * The quote engine (#111, D39): units by price basis, availability from the
 * schedule, totals only when every stop is priced, deposit from the policy.
 */
import { describe, expect, it } from 'vitest'
import { isIsoDate, quoteDay, weekday, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'

const base: Omit<QuoteStop, 'product' | 'label' | 'priceBasis' | 'guestPricePesewas'> = {
  minGuests: 1, maxGuests: null, bookingMode: 'instant', rules: [], exceptions: []
}
const everyDay = [{ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: ['10:00', '14:00'], capacityPerSlot: 20, validFrom: '2026-01-01', validTo: null }]
const cruise: QuoteStop = { ...base, product: 'cruise', label: 'Island cruise', priceBasis: 'per_person', guestPricePesewas: 35200, rules: everyDay }
const car: QuoteStop = { ...base, product: 'car', label: 'Return transfer', priceBasis: 'car', guestPricePesewas: 140800, maxGuests: 4 }
const cake: QuoteStop = { ...base, product: 'cake', label: 'Cake', priceBasis: 'group', guestPricePesewas: 60000 }
const room: QuoteStop = { ...base, product: 'room', label: 'Night with breakfast', priceBasis: 'night', guestPricePesewas: 80000, maxGuests: 2, bookingMode: 'on_request' }
const SAT = '2027-03-13'

describe('dates', () => {
  it('reads ISO dates and their local weekday', () => {
    expect(isIsoDate(SAT)).toBe(true)
    expect(isIsoDate('2027-02-30')).toBe(false)
    expect(isIsoDate('13/03/2027')).toBe(false)
    expect(weekday(SAT)).toBe(6)
  })
})

describe('units by price basis', () => {
  it('charges per person, at least the minimum', () => {
    const q = quoteDay([{ ...cruise, minGuests: 4 }], { date: SAT, guests: 2, depositPercent: 100 })
    expect(q.lines[0]).toMatchObject({ units: 4, amountPesewas: 140800, note: 'Minimum 4 people' })
  })
  it('counts cars by seats, and leaves cars to confirm without a seat count', () => {
    expect(quoteDay([car], { date: SAT, guests: 6, depositPercent: 100 }).lines[0]).toMatchObject({ units: 2, unitLabel: '2 cars', amountPesewas: 281600 })
    const unsure = quoteDay([{ ...car, maxGuests: null }], { date: SAT, guests: 6, depositPercent: 100 })
    expect(unsure.lines[0]).toMatchObject({ units: null, amountPesewas: null })
    expect(unsure.totalPesewas).toBeNull()
  })
  it('charges one group price, or one per group above the maximum', () => {
    expect(quoteDay([cake], { date: SAT, guests: 30, depositPercent: 100 }).lines[0]!.units).toBe(1)
    expect(quoteDay([{ ...cake, maxGuests: 10 }], { date: SAT, guests: 25, depositPercent: 100 }).lines[0]!.units).toBe(3)
  })
  it('counts rooms times nights', () => {
    const q = quoteDay([room], { date: SAT, guests: 5, nights: 2, depositPercent: 30 })
    expect(q.lines[0]).toMatchObject({ units: 6, unitLabel: '3 rooms × 2 nights', amountPesewas: 480000 })
  })
})

describe('availability', () => {
  it('opens on a scheduled day with its start times', () => {
    expect(quoteDay([cruise], { date: SAT, guests: 4, depositPercent: 100 }).lines[0]).toMatchObject({ availability: 'open', startTimes: ['10:00', '14:00'] })
  })
  it('is closed on an unscheduled day, an exception or outside the dates', () => {
    const weekdaysOnly = { ...cruise, rules: [{ ...everyDay[0]!, daysOfWeek: [1, 2, 3, 4, 5] }] }
    expect(quoteDay([weekdaysOnly], { date: SAT, guests: 2, depositPercent: 100 }).lines[0]!.availability).toBe('closed')
    expect(quoteDay([{ ...cruise, exceptions: [{ onDate: SAT, closed: true, capacity: null }] }], { date: SAT, guests: 2, depositPercent: 100 }).lines[0]!.availability).toBe('closed')
    expect(quoteDay([{ ...cruise, rules: [{ ...everyDay[0]!, validTo: '2027-01-31' }] }], { date: SAT, guests: 2, depositPercent: 100 }).bookable).toBe(false)
  })
  it('is full above the capacity, including a reduced capacity that day', () => {
    expect(quoteDay([cruise], { date: SAT, guests: 25, depositPercent: 100 }).lines[0]!.availability).toBe('full')
    const reduced = { ...cruise, exceptions: [{ onDate: SAT, closed: false, capacity: 6 }] }
    expect(quoteDay([reduced], { date: SAT, guests: 8, depositPercent: 100 }).bookable).toBe(false)
  })
  it('treats stops without a schedule, and on-request stops, as on request, not closed', () => {
    const q = quoteDay([car, { ...cruise, bookingMode: 'on_request' }], { date: SAT, guests: 4, depositPercent: 100 })
    expect(q.lines.map(l => l.availability)).toEqual(['on_request', 'on_request'])
    expect(q.bookable).toBe(true)
  })
})

describe('totals and deposit', () => {
  it('totals a lake day for four with the per-person share and full payment', () => {
    const q = quoteDay([car, cruise], { date: SAT, guests: 4, depositPercent: 100 })
    expect(q.totalPesewas).toBe(140800 + 4 * 35200)
    expect(q.perPersonPesewas).toBe(Math.ceil((140800 + 4 * 35200) / 4))
    expect(q.depositPesewas).toBe(q.totalPesewas)
  })
  it('takes a 30% deposit rounded up to the pesewa, the rest due 7 days before (#32)', () => {
    const q = quoteDay([{ ...cake, guestPricePesewas: 33333 }], { date: SAT, guests: 2, depositPercent: 30, balanceDaysBefore: 7, today: '2027-02-01' })
    expect(q).toMatchObject({ totalPesewas: 33333, depositPesewas: 10000, balancePesewas: 23333, balanceDueDate: '2027-03-06' })
  })
  it('pays in full when booking inside the balance window, or with no balance days (D57)', () => {
    const cakeQ = (o: { balanceDaysBefore?: number | null, today: string, depositPercent?: number }) => quoteDay([{ ...cake, guestPricePesewas: 33333 }], { date: SAT, guests: 2, depositPercent: o.depositPercent ?? 30, balanceDaysBefore: o.balanceDaysBefore, today: o.today })
    // The day before the balance would be due: still a deposit
    expect(cakeQ({ balanceDaysBefore: 7, today: '2027-03-05' })).toMatchObject({ depositPesewas: 10000, balancePesewas: 23333, balanceDueDate: '2027-03-06' })
    // On the day it would be due, or after: everything now
    expect(cakeQ({ balanceDaysBefore: 7, today: '2027-03-06' })).toMatchObject({ depositPesewas: 33333, balancePesewas: 0, balanceDueDate: null })
    expect(cakeQ({ balanceDaysBefore: 2, today: '2027-03-12' })).toMatchObject({ depositPesewas: 33333, balancePesewas: 0, balanceDueDate: null })
    expect(cakeQ({ balanceDaysBefore: null, today: '2027-02-01' })).toMatchObject({ depositPesewas: 33333, balancePesewas: 0, balanceDueDate: null })
    expect(cakeQ({ balanceDaysBefore: 7, today: '2027-02-01', depositPercent: 100 })).toMatchObject({ depositPesewas: 33333, balancePesewas: 0, balanceDueDate: null })
  })
  it('gives no total while any stop is unpriced, but keeps the priced part', () => {
    const q = quoteDay([cruise, { ...cake, guestPricePesewas: null }], { date: SAT, guests: 2, depositPercent: 100 })
    expect(q.totalPesewas).toBeNull()
    expect(q.depositPesewas).toBeNull()
    expect(q.balancePesewas).toBeNull()
    expect(q.balanceDueDate).toBeNull()
    expect(q.pricedTotalPesewas).toBe(70400)
    expect(q.lines[1]!.note).toBe('Price to confirm with the partner')
  })
  it('shows an unpublished stop with no units or price', () => {
    const q = quoteDay([cruise, { ...cake, priceBasis: null, guestPricePesewas: null }], { date: SAT, guests: 2, depositPercent: 100 })
    expect(q.lines[1]).toMatchObject({ units: null, unitLabel: '', amountPesewas: null, note: 'Not open for booking yet' })
    expect(q.totalPesewas).toBeNull()
  })
  it('never quotes for fewer than one guest', () => {
    expect(quoteDay([cruise], { date: SAT, guests: 0, depositPercent: 100 }).guests).toBe(1)
  })
})

describe('days of a trip (#201)', () => {
  const weekendCruise: QuoteStop = { ...base, product: 'cruise', label: 'Island cruise', priceBasis: 'per_person', guestPricePesewas: 35200, rules: [{ daysOfWeek: [0, 6], startTimes: ['10:00', '14:00'], capacityPerSlot: 20, validFrom: '2026-01-01', validTo: null }] }
  const chalet: QuoteStop = { ...base, product: 'chalet', label: 'Hilltop chalet', priceBasis: 'night', guestPricePesewas: 164300, maxGuests: 4, rules: [{ daysOfWeek: [5, 6], startTimes: ['14:00'], capacityPerSlot: 2, validFrom: '2026-01-01', validTo: null }] }

  it('checks each stop on its own day', () => {
    // Fri 11 Dec 2026 for 2 nights: day 0 Fri, day 1 Sat, day 2 Sun. The cruise runs at weekends only.
    const q = quoteDay([{ ...weekendCruise, day: 2 }, { ...weekendCruise, product: 'cruise-fri', day: 0 }], { date: '2026-12-11', guests: 2, nights: 2, depositPercent: 100 })
    expect(q.lines.map(l => [l.product, l.day, l.date, l.availability])).toEqual([['cruise', 2, '2026-12-13', 'open'], ['cruise-fri', 0, '2026-12-11', 'closed']])
    expect(q.bookable).toBe(false)
  })

  it('keeps a day inside the trip (one night when none is given); a stop without a day is on day 0', () => {
    expect(quoteDay([{ ...weekendCruise, day: 9 }], { date: '2026-12-11', guests: 2, nights: 2, depositPercent: 100 }).lines[0]!.day).toBe(2)
    expect(quoteDay([{ ...weekendCruise, day: 1 }], { date: SAT, guests: 2, depositPercent: 100 }).lines[0]!.day).toBe(1)
    expect(quoteDay([weekendCruise], { date: SAT, guests: 2, depositPercent: 100 }).lines[0]).toMatchObject({ day: 0, date: SAT })
  })

  it('checks a stay on every night, counting rooms per night', () => {
    const fri = quoteDay([chalet], { date: '2026-12-11', guests: 8, nights: 2, depositPercent: 100 }).lines[0]!
    expect([fri.availability, fri.amountPesewas, fri.unitLabel]).toEqual(['open', 164300 * 4, '2 rooms × 2 nights'])
    // Sat and Sun: the chalet is closed on Sunday night
    expect(quoteDay([chalet], { date: '2026-12-12', guests: 2, nights: 2, depositPercent: 100 }).lines[0]!.availability).toBe('closed')
    // Nine people need three chalets; there are two
    expect(quoteDay([chalet], { date: '2026-12-11', guests: 9, nights: 1, depositPercent: 100 }).lines[0]!.availability).toBe('full')
  })
})
