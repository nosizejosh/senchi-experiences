import { describe, expect, it } from 'vitest'
import { departureKey, quoteDay, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'
import { slotsFor, soldOutDays } from '../../../layers/catalogue/shared/utils/slots'
import { layoutDay, startOptions, type LayoutStop } from '../../../layers/catalogue/shared/utils/dayLayout'
import { allocate, freeSpace, holdNeeds, type LockedSlot } from '../../../layers/booking/shared/utils/holds'

/** Sold-out departures (#734, D332): what a guest sees is what booking would answer */
const D = '2027-03-06'
const every = [0, 1, 2, 3, 4, 5, 6]
const rule = (startTimes: string[], capacityPerSlot = 10, daysOfWeek = every) => ({ daysOfWeek, startTimes, capacityPerSlot, validFrom: '2026-01-01', validTo: null })
const cruise = (over: Partial<QuoteStop> = {}): QuoteStop => ({ product: 'cruise', label: 'Cruise', priceBasis: 'per_person', guestPricePesewas: 41100, minGuests: 1, maxGuests: null, bookingMode: 'instant', rules: [rule(['10:00', '14:00'])], exceptions: [], ...over })
const line = (stop: QuoteStop, guests = 2) => quoteDay([stop], { date: D, guests, depositPercent: 100 }).lines[0]!
const free = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([t, n]) => [departureKey(D, t), n]))

describe('a departure with nothing left (#734)', () => {
  it('leaves the other departures open, and says which is sold out', () => {
    expect(line(cruise({ free: free({ '10:00': 0 }) }))).toMatchObject({ availability: 'open', startTimes: ['14:00'], fullTimes: ['10:00'], soldOutTimes: ['10:00'] })
  })

  it('is sold out for the day once every departure is, and the day can\'t be booked', () => {
    const q = quoteDay([cruise({ free: free({ '10:00': 0, '14:00': 0 }) })], { date: D, guests: 2, depositPercent: 100 })
    expect(q.lines[0]).toMatchObject({ availability: 'full', soldOut: true, startTimes: ['10:00', '14:00'], fullTimes: ['10:00', '14:00'] })
    expect(q.bookable).toBe(false)
  })

  it('is full, not sold out, when some places are left but too few for the group', () => {
    const l = line(cruise({ free: free({ '10:00': 3, '14:00': 0 }) }), 4)
    expect(l).toMatchObject({ availability: 'full', fullTimes: ['10:00', '14:00'], soldOutTimes: ['14:00'] })
    expect(l.soldOut).toBeUndefined()
  })

  it('counts a minimum group: two places left can\'t take anyone when the smallest booking is four', () => {
    expect(line(cruise({ minGuests: 4, free: free({ '10:00': 2, '14:00': 3 }) }), 4).soldOut).toBe(true)
  })

  it('has all its schedule\'s places while nothing is sold, and says nothing about full times', () => {
    const l = line(cruise())
    expect(l).toMatchObject({ availability: 'open', startTimes: ['10:00', '14:00'] })
    expect(Object.keys(l)).not.toEqual(expect.arrayContaining(['fullTimes']))
  })

  it('works for a product that runs all day', () => {
    expect(line(cruise({ rules: [rule([], 5)], free: free({ '': 0 }) }))).toMatchObject({ availability: 'full', soldOut: true, startTimes: [] })
    expect(line(cruise({ rules: [rule([], 5)], free: free({ '': 2 }) })).availability).toBe('open')
  })

  it('takes each pick-up\'s cars off the day before the next flight\'s', () => {
    const car = cruise({ product: 'car', priceBasis: 'car', maxGuests: 4, rules: [rule([], 1)], arrivals: [{ people: 2, childSeats: 0, bags: 2 }, { people: 2, childSeats: 0, bags: 2 }] })
    expect(quoteDay([car], { date: D, guests: 4, depositPercent: 100 }).lines.map(l => l.availability)).toEqual(['open', 'full'])
  })
})

describe('booking after it sold out (#734)', () => {
  const scheduled = new Set(['cruise'])
  it('asks for the departure the guest picked, though it is full now, never another', () => {
    const stop = cruise({ free: free({ '10:00': 0 }) })
    const q = quoteDay([stop], { date: D, guests: 2, depositPercent: 100 })
    expect(holdNeeds(q, [stop], scheduled, { cruise: '10:00' })[0]!.startTime).toBe('10:00')
    expect(holdNeeds(q, [stop], scheduled)[0]!.startTime).toBeNull()
  })
})

describe('the quote and booking agree, whatever is sold (#734)', () => {
  // A small seeded generator, so a failure can be run again
  let seed = 734
  const rnd = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return Math.floor(seed / 65536) % n
  }
  it('says open exactly when booking would find a place, for 500 random days', () => {
    const TIMES = ['08:00', '10:00', '14:00']
    let open = 0
    for (let i = 0; i < 500; i++) {
      const times = TIMES.filter(() => rnd(2))
      const rules = [rule(times, 1 + rnd(6)), ...(rnd(3) ? [] : [rule(TIMES.slice(rnd(3)), 1 + rnd(6))])]
      const exceptions = rnd(4) ? [] : [{ onDate: D, closed: false, capacity: rnd(6) }]
      // Slots as they are made from the schedule, some sold, some held, some closed; now and then one not made yet
      const slots: LockedSlot[] = slotsFor(rules, exceptions, D, 1).map((s, n) => ({ id: `s${n}`, productId: 'p', ...s, closed: rnd(8) === 0, booked: rnd(5), heldLive: rnd(3) }))
      const made = slots.filter(() => rnd(6))
      const asBooked = slots.map(s => made.includes(s) ? s : { ...s, booked: 0, heldLive: 0, closed: false })
      const stop = cruise({ rules, exceptions, free: Object.fromEntries(made.map(s => [departureKey(s.onDate, s.startTime), freeSpace(s)])) })
      const guests = 1 + rnd(5)
      const q = quoteDay([stop], { date: D, guests, depositPercent: 100 })
      const all = [...new Set([...q.lines[0]!.startTimes, ...(q.lines[0]!.fullTimes ?? [])])]
      const fits = (time?: string) => allocate(holdNeeds(q, [stop], new Set(['cruise']), time ? { cruise: time } : {}), new Map([['cruise', 'p']]), asBooked).ok
      expect(q.bookable, `day ${i}`).toBe(fits())
      if (all.length > 1) for (const t of all) expect(!q.lines[0]!.fullTimes?.includes(t), `day ${i} at ${t}`).toBe(fits(t))
      if (q.bookable) open++
    }
    // Both answers came up often enough to mean something
    expect(open).toBeGreaterThan(100)
    expect(open).toBeLessThan(400)
  })
})

describe('the planner lays out around a sold-out departure (#734)', () => {
  const stop = (over: Partial<LayoutStop> = {}): LayoutStop => ({ product: 'cruise', label: 'Island cruise', kind: 'experience', durationMinutes: 120, startTimes: ['14:00'], fullTimes: ['10:00'], soldOutTimes: ['10:00'], ...over })
  const placed = (s: LayoutStop) => layoutDay([s]).find(i => i.type === 'stop')!
  it('puts the stop on the next one with room', () => {
    expect(placed(stop())).toMatchObject({ start: '14:00', clash: null })
  })
  it('says so when the guest had picked the one that sold out', () => {
    expect(placed(stop({ at: '10:00' }))).toMatchObject({ start: '10:00', clash: 'The 10:00 is sold out; there\'s room at 14:00' })
    expect(placed(stop({ at: '10:00', soldOutTimes: [] }))).toMatchObject({ clash: 'The 10:00 has too few places left for all of you; there\'s room at 14:00' })
  })
  it('shows it in the start times, marked', () => {
    expect(startOptions([stop()], 'cruise').map(o => [o.at, o.full ?? null])).toEqual([['10:00', 'sold out'], ['14:00', null]])
  })
})

describe('sold-out dates on a product\'s page (#734)', () => {
  const person = { priceBasis: 'per_person' as const, minGuests: 1 }
  it('names the times while others still run, and the whole day when none does', () => {
    const f = { [departureKey(D, '10:00')]: 0, [departureKey('2027-03-07', '10:00')]: 0, [departureKey('2027-03-07', '14:00')]: 0 }
    expect(soldOutDays(person, [rule(['10:00', '14:00'])], [], f, D, 3)).toEqual([{ date: D, times: ['10:00'] }, { date: '2027-03-07', times: null }])
  })
  it('leaves out closed dates and days with places', () => {
    expect(soldOutDays(person, [rule(['10:00'])], [{ onDate: D, closed: true, capacity: null }], { [departureKey(D, '10:00')]: 0 }, D, 1)).toEqual([])
    expect(soldOutDays(person, [rule(['10:00'])], [], {}, D, 7)).toEqual([])
  })
  it('counts two places left as sold out where the smallest booking is three', () => {
    expect(soldOutDays({ ...person, minGuests: 3 }, [rule(['10:00'])], [], { [departureKey(D, '10:00')]: 2 }, D, 1)).toEqual([{ date: D, times: null }])
  })
})
