import { unitsText } from '../../../layers/booking/shared/utils/partnerPortal'
import { describe, expect, it } from 'vitest'
import { arrivalWords, carsFor, cleanArrival, shareRides, together, withoutFlights, type ArrivalCount } from '../../../layers/catalogue/shared/utils/pickup'
import { quoteDay, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'
import { layoutDay, type LayoutStop } from '../../../layers/catalogue/shared/utils/dayLayout'
import { linesToLayout, type LineForLayout } from '../../../layers/booking/shared/utils/tripCard'
import { holdNeeds } from '../../../layers/booking/shared/utils/holds'
import { shareAmount } from '../../../layers/booking/shared/utils/staff'

/** Flights landing close together share cars (#737, D333) */
const FRI = '2027-03-12'
const CAR = 140800
const fl = (at: string, people: number, bags = people, over: Partial<ArrivalCount> = {}): ArrivalCount => ({ at, people, childSeats: 0, bags, share: true, ...over })
const opts = { window: 60, seats: 4, bagsPerCar: 4 }
const pickup = (arrivals: ArrivalCount[], over: Partial<QuoteStop> = {}): QuoteStop => ({ product: 'pickup', label: 'Kotoka arrivals to Senchi', priceBasis: 'car', guestPricePesewas: CAR, minGuests: 1, maxGuests: 4, bookingMode: 'instant', rules: [], exceptions: [], kind: 'transfer', bagsPerCar: 4, shareMinutes: 60, arrivals, ...over })
const quote = (stop: QuoteStop, guests = 8) => quoteDay([stop], { date: FRI, guests, depositPercent: 100 })

describe('who rides together', () => {
  it('puts two half-empty cars into one when they land inside the window', () => {
    expect(shareRides([fl('16:20', 2), fl('16:45', 2)], opts)).toEqual([[0, 1]])
  })
  it('takes the window as the longest wait: an hour is in, a minute more is not', () => {
    expect(shareRides([fl('16:00', 2), fl('17:00', 2)], opts)).toEqual([[0, 1]])
    expect(shareRides([fl('16:00', 2), fl('17:01', 2)], opts)).toEqual([[0], [1]])
  })
  it('never keeps anyone waiting when it saves no car', () => {
    expect(shareRides([fl('16:20', 4), fl('16:45', 4)], opts)).toEqual([[0], [1]])
  })
  it('counts big bags, not only seats', () => {
    expect(shareRides([fl('16:20', 1, 3), fl('16:45', 1, 3)], opts)).toEqual([[0], [1]])
  })
  it('keeps to the partner\'s children\'s seats together', () => {
    const list = [fl('16:20', 2, 1, { childSeats: 1 }), fl('16:45', 2, 1, { childSeats: 1 })]
    expect(shareRides(list, { ...opts, childSeats: 1 })).toEqual([[0], [1]])
    expect(shareRides(list, { ...opts, childSeats: 2 })).toEqual([[0, 1]])
  })
  it('leaves out a flight that didn\'t say it may, one with no time, another day\'s, and everything at 0 minutes', () => {
    expect(shareRides([fl('16:20', 2), { ...fl('16:45', 2), share: undefined }], opts)).toEqual([[0], [1]])
    expect(shareRides([fl('16:20', 2), fl('', 2)], opts)).toEqual([[0], [1]])
    expect(shareRides([fl('16:20', 2), fl('16:45', 2, 2, { day: 1 })], opts)).toEqual([[0], [1]])
    expect(shareRides([fl('16:20', 2), fl('16:20', 2)], { ...opts, window: 0 })).toEqual([[0], [1]])
  })
  it('names the ride by the first to land, whatever order they were added in', () => {
    expect(shareRides([fl('16:45', 2), fl('16:20', 2)], opts)).toEqual([[1, 0]])
  })
  it('of two ways to save a car, picks the shorter wait', () => {
    // 16:00 or 16:50 can ride with 16:40: ten minutes beats forty
    expect(shareRides([fl('16:00', 2), fl('16:40', 2), fl('16:50', 2)], opts)).toEqual([[0], [1, 2]])
  })

  it('has the fewest cars and then the least waiting of every way to split the day, over 300 random days', () => {
    let seed = 737
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return Math.floor(seed / 65536) % n
    }
    const mins = (a: ArrivalCount) => Number(a.at!.slice(0, 2)) * 60 + Number(a.at!.slice(3))
    const cost = (list: ArrivalCount[], rides: number[][]) => rides.reduce((c, r) => {
      const all = r.map(i => list[i]!)
      const last = Math.max(...all.map(mins))
      return { cars: c.cars + carsFor(together(all), 4, 4), wait: c.wait + all.reduce((n, a) => n + (last - mins(a)) * a.people, 0) }
    }, { cars: 0, wait: 0 })
    let shared = 0
    for (let d = 0; d < 300; d++) {
      const list = Array.from({ length: 1 + rnd(6) }, () => fl(`1${rnd(3)}:${String(rnd(12) * 5).padStart(2, '0')}`, 1 + rnd(5), rnd(7)))
      const got = shareRides(list, opts)
      expect(got.flat().sort()).toEqual(list.map((_, i) => i))
      for (const r of got) expect(Math.max(...r.map(i => mins(list[i]!))) - Math.min(...r.map(i => mins(list[i]!)))).toBeLessThanOrEqual(60)
      // Every way to cut the day, in order of landing, into runs inside the window
      const order = list.map((_, i) => i).sort((a, b) => mins(list[a]!) - mins(list[b]!) || a - b)
      let best = { cars: Infinity, wait: Infinity }
      for (let cut = 0; cut < 2 ** (order.length - 1); cut++) {
        const rides: number[][] = [[order[0]!]]
        for (let i = 1; i < order.length; i++) {
          if (cut & (1 << (i - 1))) rides.push([order[i]!])
          else rides.at(-1)!.push(order[i]!)
        }
        if (rides.some(r => mins(list[r.at(-1)!]!) - mins(list[r[0]!]!) > 60)) continue
        const c = cost(list, rides)
        if (c.cars < best.cars || (c.cars === best.cars && c.wait < best.wait)) best = c
      }
      expect(cost(list, got), `day ${d}`).toEqual(best)
      if (got.some(r => r.length > 1)) shared++
    }
    expect(shared).toBeGreaterThan(50)
  })
})

describe('the quote engine prices the ride (#737, D39)', () => {
  it('has one car for two flights, on the first to land, and nothing for the other', () => {
    const q = quote(pickup([fl('16:45', 2), fl('16:20', 2)]))
    expect(q.totalPesewas).toBe(CAR)
    expect(q.lines.map(l => [l.arrival, l.units, l.amountPesewas])).toEqual([[0, 0, 0], [1, 1, CAR]])
    expect(q.lines.map(l => l.ride)).toEqual([{ n: 1, first: '16:20', last: '16:45' }, { n: 1, first: '16:20', last: '16:45' }])
    expect(q.lines[1]!.note).toBe('A car for up to 4 and 4 big bags, shared with the flights landing by 16:45; leaves once the 16:45 flight is in, about 25 minutes later')
    expect(q.lines[0]!.note).toBe('Rides with the 16:20 flight; leaves once everyone is in')
  })
  it('tells the partner who has the cars and who is in them, in the words their messages use', () => {
    const q = quote(pickup([fl('16:20', 2), fl('16:45', 1), fl('19:00', 1)]))
    expect(q.lines.map(l => unitsText(l.units, l.unitLabel))).toEqual(['1 car for 2 flights, 16:20 to 16:45', '1 person in the 16:20 flight\'s cars', '1 car'])
  })
  it('keeps the rides a booking was made with, whatever the window and seats for children are now', () => {
    const ride = { n: 0, first: '16:20', last: '16:45' }
    const q = quote(pickup([fl('16:20', 2, 2, { ride, childSeats: 1 }), fl('16:45', 2, 2, { ride, childSeats: 1 }), fl('16:45', 1, 0)], { shareMinutes: 0, childSeats: 1 }))
    expect(q.lines.map(l => [l.units, l.ride?.n])).toEqual([[1, 0], [0, 0], [1, undefined]])
  })
  it('counts the cars for everyone in the ride', () => {
    const q = quote(pickup([fl('16:20', 3, 5), fl('16:45', 2, 3)]))
    expect(q.lines.map(l => l.units)).toEqual([2, 0])
    expect(q.lines[0]!.note).toMatch(/^2 cars for 5 people and 8 big bags, shared/)
  })
  it('prices each flight\'s own cars when nobody asked to share, or the setting is 0', () => {
    const alone = [fl('16:20', 2, 2, { share: undefined }), fl('16:45', 2, 2, { share: undefined })]
    expect(quote(pickup(alone)).totalPesewas).toBe(2 * CAR)
    expect(quote(pickup(alone)).lines[0]!.ride).toBeUndefined()
    expect(quote(pickup([fl('16:20', 2), fl('16:45', 2)], { shareMinutes: 0 })).totalPesewas).toBe(2 * CAR)
  })
  it('holds the ride\'s cars once, and the other line is as open as they are', () => {
    const rules = [{ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: [], capacityPerSlot: 1, validFrom: '2026-01-01', validTo: null }]
    const stop = pickup([fl('16:20', 2), fl('16:45', 2)], { rules })
    const q = quote(stop)
    expect(q.bookable).toBe(true)
    expect(holdNeeds(q, [stop], new Set(['pickup'])).map(n => [n.line, n.quantity])).toEqual([[0, 1]])
    const none = quote(pickup([fl('16:20', 2), fl('16:45', 2)], { rules, free: { [`${FRI} `]: 0 } }))
    expect(none.lines.map(l => [l.availability, l.soldOut])).toEqual([['full', true], ['full', true]])
  })
})

describe('the day waits for the last flight', () => {
  const stop = (ride: boolean): LayoutStop => ({ product: 'pickup', label: 'Kotoka arrivals', kind: 'transfer', durationMinutes: null, waitMinutes: 45, arrivals: [{ at: '10:00', ...(ride ? { ride: 0 } : {}) }, { at: '10:25', ...(ride ? { ride: 0 } : {}) }] })
  const drives = (s: LayoutStop) => layoutDay([s]).filter(i => i.type === 'travel').map(i => i.type === 'travel' && i.start)
  it('drives on once, 45 minutes after the last landing', () => {
    expect(drives(stop(true))).toEqual(['11:10'])
    expect(drives(stop(false))).toEqual(['10:45', '11:10'])
  })
  it('lays a booking out the same way', () => {
    const line = (at: string): LineForLayout => ({ slug: 'pickup', label: 'Kotoka arrivals', day: 0, startTime: at, kind: 'transfer', durationMinutes: null, waitMinutes: 45, arrival: { at, ride: { n: 0 } } })
    expect(drives(linesToLayout([line('10:00'), line('10:25')])[0]!)).toEqual(['11:10'])
  })
})

describe('around it', () => {
  it('sends a landing time to be priced only for flights that may share, and never a flight number', () => {
    const sent = withoutFlights({ stops: [{ product: 'pickup', arrivals: [{ flight: 'KL 589', at: '16:20', people: 2, share: true }, { flight: 'BA 81', at: '18:00', people: 1 }] }] })
    expect(sent.stops[0]!.arrivals).toEqual([{ people: 2, share: true, at: '16:20' }, { people: 1 }])
  })
  it('keeps the choice on the phone, for a landing only', () => {
    const o = { guests: 4, nights: 0 }
    expect(cleanArrival({ flight: 'KL 589', at: '16:20', people: 2, share: true }, o)).toMatchObject({ share: true })
    expect(cleanArrival({ at: '16:20', people: 2, share: 'yes' }, o)).not.toHaveProperty('share')
    expect(cleanArrival({ at: '16:20', people: 2, share: true, out: true }, o)).not.toHaveProperty('share')
  })
  it('tells the driver and the guest which flights share', () => {
    expect(arrivalWords({ flight: 'BA 81', at: '16:45', people: 2, childSeats: 0, bags: 2, ride: { n: 0, first: '16:20', last: '16:45' } })).toBe('Flight BA 81, lands 16:45 · 2 people, 2 big bags · shares cars with the flights landing 16:20 to 16:45')
  })
  it('puts a staff quote\'s price on the lines with cars', () => {
    expect(shareAmount(100001, [2, 0, 1])).toEqual([66668, 0, 33333])
    expect(shareAmount(400000, [1, 3])).toEqual([100000, 300000])
    expect(shareAmount(100, [null, 1, 1])).toEqual([34, 33, 33])
  })
})
