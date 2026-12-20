/** Slots from schedule rules (#34) */
import { describe, expect, it } from 'vitest'
import { slotChanges, slotsFor, type SlotHave } from '../../../layers/catalogue/shared/utils/slots'
import { BOOKING_DEFAULTS } from '../../../layers/booking/shared/utils/bookingRules'

const weekend = { daysOfWeek: [0, 6], startTimes: ['10:00', '14:00'], capacityPerSlot: 20, validFrom: '2027-01-01', validTo: null }

describe('slotsFor', () => {
  it('makes a slot per start time on the rule\'s days only', () => {
    // Fri 1 Jan to Mon 4 Jan 2027: Sat 2 and Sun 3 have slots
    const s = slotsFor([weekend], [], '2027-01-01', 4)
    expect(s.map(x => `${x.onDate} ${x.startTime} ${x.capacity}`)).toEqual([
      '2027-01-02 10:00 20', '2027-01-02 14:00 20', '2027-01-03 10:00 20', '2027-01-03 14:00 20'
    ])
  })
  it('120 days ahead by default (System → Bookings, #657)', () => {
    const daily = { daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: ['14:00'], capacityPerSlot: 1, validFrom: '2026-01-01', validTo: null }
    const s = slotsFor([daily], [], '2027-01-01', BOOKING_DEFAULTS.slotDays)
    expect(s.length).toBe(120)
    expect(s.at(-1)!.onDate).toBe('2027-04-30')
  })
  it('respects valid from and to', () => {
    const s = slotsFor([{ ...weekend, validFrom: '2027-01-03', validTo: '2027-01-09' }], [], '2027-01-01', 14)
    expect([...new Set(s.map(x => x.onDate))]).toEqual(['2027-01-03', '2027-01-09'])
  })
  it('a rule with no start times is one all-day slot', () => {
    expect(slotsFor([{ ...weekend, startTimes: [] }], [], '2027-01-02', 1)).toEqual([{ onDate: '2027-01-02', startTime: '', capacity: 20, closed: false }])
  })
  it('a closed day keeps its slots, closed; a changed day takes the new places', () => {
    const s = slotsFor([weekend], [{ onDate: '2027-01-02', closed: true, capacity: null }, { onDate: '2027-01-03', closed: false, capacity: 6 }], '2027-01-02', 2)
    expect(s.map(x => [x.onDate, x.startTime, x.capacity, x.closed])).toEqual([
      ['2027-01-02', '10:00', 20, true], ['2027-01-02', '14:00', 20, true], ['2027-01-03', '10:00', 6, false], ['2027-01-03', '14:00', 6, false]
    ])
  })
})

describe('slotChanges', () => {
  const have = (onDate: string, startTime: string, extra: Partial<SlotHave> = {}): SlotHave => ({ id: `${onDate}-${startTime}`, onDate, startTime, capacity: 20, closed: false, held: 0, booked: 0, ...extra })
  it('adds the new, changes what differs, leaves the rest', () => {
    const plan = slotsFor([weekend], [{ onDate: '2027-01-03', closed: false, capacity: 6 }], '2027-01-02', 2)
    const c = slotChanges(plan, [have('2027-01-02', '10:00'), have('2027-01-03', '10:00')])
    expect(c.insert.map(x => `${x.onDate} ${x.startTime}`)).toEqual(['2027-01-02 14:00', '2027-01-03 14:00'])
    expect(c.update).toEqual([{ id: '2027-01-03-10:00', capacity: 6, closed: false }])
    expect(c.remove).toEqual([])
    expect(c.close).toEqual([])
  })
  it('removes a slot no longer in the rules, but closes one that has holds or bookings', () => {
    const plan = slotsFor([{ ...weekend, startTimes: ['10:00'] }], [], '2027-01-02', 1)
    const c = slotChanges(plan, [have('2027-01-02', '10:00'), have('2027-01-02', '14:00'), have('2027-01-02', '16:00', { booked: 2 })])
    expect(c.remove).toEqual(['2027-01-02-14:00'])
    expect(c.close).toEqual(['2027-01-02-16:00'])
  })
})
