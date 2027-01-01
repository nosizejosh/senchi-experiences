import { describe, expect, it } from 'vitest'
import { smallerCarWords, driverLine, fitOf, guestCar, outFor, overlaps, paintOf, plateOpen, tellAt, type RideOut } from '../../../layers/tripdays/shared/utils/rideCar'

/** Which car goes for a ride (#1123, D533, D534) */
const at = (iso: string) => Date.parse(`${iso}:00Z`)
const o = { gapMinutes: 30, unknownMinutes: 120 }
const ride = (x: Partial<RideOut> = {}): RideOut => ({ date: '2027-01-16', time: '07:00', road: { out: 30, trip: 120, home: 100 }, waitHours: null, byDay: false, minutes: null, ...x })

describe('the car they booked, a bigger one or a smaller one', () => {
  const minibus = { kind: 'minibus' as const, seats: 14 }
  it.each([
    [{ kind: 'minibus' as const, seats: 14 }, 'same'],
    [{ kind: 'bus' as const, seats: 29 }, 'bigger'],
    [{ kind: 'minibus' as const, seats: 18 }, 'bigger'],
    [{ kind: 'bus' as const, seats: 14 }, 'bigger'],
    [{ kind: 'minibus' as const, seats: 12 }, 'smaller'],
    [{ kind: 'big_car' as const, seats: 6 }, 'smaller'],
    // As many seats in a smaller sort of car is not what they booked
    [{ kind: 'big_car' as const, seats: 14 }, 'smaller'],
    // A bus with fewer seats than the minibus is smaller too
    [{ kind: 'bus' as const, seats: 12 }, 'smaller']
  ])('%o is %s', (car, fit) => { expect(fitOf(minibus, car)).toBe(fit) })
})

describe('how long a car is out', () => {
  it('is the whole drive: to the guest, the trip, home, and time to get ready', () => {
    expect(outFor(ride(), o)).toEqual({ from: at('2027-01-16T06:30'), until: at('2027-01-16T11:10') })
  })
  it('waits, drives them back and goes home from where it picked them up', () => {
    // 07:00 + 2 h + 3 h + 2 h + 30 min home + 30 min
    expect(outFor(ride({ waitHours: 3 }), o)).toEqual({ from: at('2027-01-16T06:30'), until: at('2027-01-16T15:00') })
  })
  it('is gone for the day when it is hired by the day, and past midnight when the drive is', () => {
    expect(outFor(ride({ byDay: true }), o).until).toBe(at('2027-01-17T00:00'))
    // From the start of it too: nothing at six that is hired from seven
    expect(outFor(ride({ byDay: true }), o).from).toBe(at('2027-01-16T00:00'))
    expect(outFor(ride({ byDay: true, time: '22:00' }), o).until).toBe(at('2027-01-17T02:10'))
  })
  it('takes the product\'s length, then the setting, where no road was measured; and the whole day with no time', () => {
    expect(outFor(ride({ road: null, minutes: 45 }), o)).toEqual({ from: at('2027-01-16T07:00'), until: at('2027-01-16T08:15') })
    expect(outFor(ride({ road: null }), o).until).toBe(at('2027-01-16T09:30'))
    expect(outFor(ride({ time: '' }), o)).toEqual({ from: at('2027-01-16T00:00'), until: at('2027-01-17T00:00') })
  })
  it('two rides cross only when one begins before the other is back', () => {
    const first = outFor(ride(), o)
    expect(overlaps(first, { from: at('2027-01-16T11:10'), until: at('2027-01-16T12:00') })).toBe(false)
    expect(overlaps(first, { from: at('2027-01-16T11:09'), until: at('2027-01-16T12:00') })).toBe(true)
    expect(overlaps(first, { from: at('2027-01-16T05:00'), until: at('2027-01-16T06:30') })).toBe(false)
  })
})

describe('what a guest reads, and when (D205)', () => {
  const car = { colour: 'White', make: 'Toyota', model: 'Hiace', kind: 'minibus' as const, seats: 14, plate: 'GT 5512-20', driverName: 'Kwame Mensah', driverPhone: '+233240000000' }
  const on = { date: '2027-01-16', time: '07:00' }
  const seen = (iso: string, x = on) => guestCar(car, x, new Date(at(iso)))
  it('the car and a first name before, and nothing that could find the driver', () => {
    const c = seen('2027-01-16T04:59')
    expect(c).toEqual({ words: 'White Toyota Hiace', colour: 'White', kind: 'minibus', seats: 14, driver: 'Kwame', plate: null, phone: null })
    expect(JSON.stringify(c)).not.toMatch(/5512|Mensah|233/)
  })
  it('the plate and the number from two hours before to two hours after', () => {
    expect([seen('2027-01-16T05:00').plate, seen('2027-01-16T09:00').phone, seen('2027-01-16T09:01').plate]).toEqual(['GT 5512-20', '+233240000000', null])
  })
  it('a pick-up just after midnight opens the evening before, and one with no time on its day', () => {
    expect(plateOpen({ date: '2027-01-16', time: '00:30' }, new Date(at('2027-01-15T22:30')))).toBe(true)
    expect([plateOpen({ date: '2027-01-16', time: '' }, new Date(at('2027-01-15T23:59'))), plateOpen({ date: '2027-01-16', time: '' }, new Date(at('2027-01-16T00:00')))]).toEqual([false, true])
  })
  it('the message goes at the same two hours, or in the morning for one with no time', () => {
    expect(tellAt('2027-01-16', '07:00', 450)).toBe(at('2027-01-16T05:00'))
    expect(tellAt('2027-01-16', '01:00', 450)).toBe(at('2027-01-15T23:00'))
    expect(tellAt('2027-01-16', '', 450)).toBe(at('2027-01-16T07:30'))
  })
  it('names every car of a ride that needs two, and a number once', () => {
    const two = driverLine([car, { ...car, plate: 'GT 5513-20', driverName: 'Yaw' }])
    expect(two).toEqual({ name: 'Kwame Mensah and Yaw', phone: '+233240000000', car: 'White Toyota Hiace, GT 5512-20 and White Toyota Hiace, GT 5513-20' })
  })
})

it('the question says what comes, what goes back and until when', () => {
  const a = { by: 'Ridge Road Cars', car: 'Black Toyota Highlander', seats: 6, day: 'Sat 16 Jan', back: 'GH₵352', until: '18:00 on Fri 15 Jan' }
  expect(smallerCarWords(a)).toBe('Ridge Road Cars would like to send a smaller car on Sat 16 Jan: a Black Toyota Highlander with 6 seats. You would get GH₵352 back. Say yes or no on your booking by 18:00 on Fri 15 Jan. If you don\'t answer, the one you booked stays.')
  expect(smallerCarWords({ ...a, back: null })).not.toContain('back')
})

it('a paint we don\'t know is drawn grey', () => {
  expect([paintOf('Pearl white'), paintOf('Silver'), paintOf('Chameleon')]).toEqual(['#ffffff', '#b9c0c4', '#8e9a9f'])
})
