import { describe, expect, it } from 'vitest'
import {
  canUndo, contactWindowOpen, currentStop, dayOver, distanceMetres, farWords, isLiveDay, latest, minutesUntil, nearMeetingPlace, nowWords, pickupLate,
  shareEndsAt, shareState, standing, tapProblem, tapsFor, thenList, untilWords, type LiveStop, type TripEvent
} from '../../../layers/booking/shared/utils/liveDay'

// A Lake day-out on Saturday 13 March 2027: a pick-up in East Legon at 07:00, then the cruise at 09:00
const DAY = '2027-03-13'
const pickup: LiveStop = { lineId: 'L1', date: DAY, time: '07:00', label: 'Pick-up in East Legon', who: 'Senchi Transfers', transfer: true, place: null }
const cruise: LiveStop = { lineId: 'L2', date: DAY, time: '09:00', label: 'Island cruise', who: 'Dodi World', transfer: false, place: 'Akosombo port' }
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00Z`)
let n = 0
const ev = (lineId: string, kind: TripEvent['kind'], hhmm: string, o: Partial<TripEvent> = {}): TripEvent =>
  ({ id: `e${++n}`, lineId, kind, minutes: null, undoes: null, at: `${DAY}T${hhmm}:00.000Z`, source: 'partner', ...o })

describe('taps', () => {
  it('a transfer has On my way, Here and Picked up; every other stop has Guests arrived, Boarding and Back', () => {
    expect(tapsFor(true)).toEqual(['on_my_way', 'here', 'picked_up'])
    expect(tapsFor(false)).toEqual(['guests_arrived', 'boarding', 'back'])
  })
  it('refuses a tap that belongs to the other kind, and On my way without the minutes the driver chose', () => {
    expect(tapProblem(true, 'boarding', null)).toMatch(/On my way, Here and Picked up/)
    expect(tapProblem(false, 'here', null)).toMatch(/Guests arrived, Boarding and Back/)
    expect(tapProblem(true, 'on_my_way', null)).toMatch(/10, 20, 30, 40 or 60/)
    expect(tapProblem(true, 'on_my_way', 45)).toMatch(/10, 20, 30, 40 or 60/)
    expect(tapProblem(true, 'here', 20)).toMatch(/only go with On my way/)
  })
  it('takes On my way with each minute choice, and the other taps with none', () => {
    for (const m of [10, 20, 30, 40, 60]) expect(tapProblem(true, 'on_my_way', m)).toBeNull()
    expect(tapProblem(true, 'here', null)).toBeNull()
    expect(tapProblem(false, 'boarding', undefined)).toBeNull()
  })
})

describe('standing, latest and undo', () => {
  it('an undone tap and its undo row are gone, and the one before shows again', () => {
    const a = ev('L1', 'on_my_way', '06:20', { minutes: 40 })
    const b = ev('L1', 'here', '06:58')
    const u = ev('L1', 'undone', '06:59', { undoes: b.id })
    expect(standing([a, b, u]).map(e => e.id)).toEqual([a.id])
    expect(latest([a, b, u], 'L1')?.kind).toBe('on_my_way')
  })
  it('keeps each line on its own', () => {
    const a = ev('L1', 'on_my_way', '06:20', { minutes: 40 })
    const b = ev('L2', 'boarding', '08:50')
    expect(latest([a, b], 'L2')?.kind).toBe('boarding')
    expect(latest([a, b], 'L3')).toBeNull()
  })
  it('allows an undo only of the latest tap, by the same side, within 2 minutes', () => {
    const a = ev('L1', 'on_my_way', '06:20', { minutes: 40 })
    const b = ev('L1', 'here', '06:58')
    const all = [a, b]
    expect(canUndo(all, b.id, 'partner', new Date(`${DAY}T06:59:59Z`))).toBe(true)
    expect(canUndo(all, b.id, 'partner', new Date(`${DAY}T07:00:30Z`))).toBe(false)
    expect(canUndo(all, a.id, 'partner', new Date(`${DAY}T06:59:00Z`))).toBe(false)
    expect(canUndo(all, b.id, 'guest', new Date(`${DAY}T06:59:00Z`))).toBe(false)
    expect(canUndo(all, 'nope', 'partner', at('06:59'))).toBe(false)
  })
})

describe('time words', () => {
  it('counts minutes to a stop and says them', () => {
    expect(minutesUntil(DAY, '07:00', at('06:22'))).toBe(38)
    expect(minutesUntil(DAY, '', at('06:22'))).toBeNull()
    expect(untilWords(38)).toBe('in 38 min')
    expect(untilWords(143)).toBe('in 2 h 23')
    expect(untilWords(120)).toBe('in 2 h')
    expect(untilWords(0)).toBe('now')
    expect(untilWords(-5)).toBe('now')
  })
})

describe('the Now card for a pick-up', () => {
  it('before any tap, says when they collect and promises to say when they start', () => {
    const w = nowWords(pickup, [], at('06:00'))
    expect(w.title).toBe('Your driver will collect you at 07:00')
    expect(w.step).toBe(0)
    expect(w.late).toBe(false)
    expect(w.updated).toBeNull()
  })
  it('after On my way, says it is the driver\'s estimate, with who and when they told me', () => {
    const w = nowWords(pickup, [ev('L1', 'on_my_way', '06:20', { minutes: 40 })], at('06:22'))
    expect(w.title).toBe('Your driver is on the way')
    expect(w.line).toBe('About 40 minutes, as Senchi Transfers told me at 06:20. That\'s their estimate, not a map.')
    expect(w.step).toBe(1)
    expect(w.updated).toBe('06:20')
  })
  it('says Here, then Picked up', () => {
    const here = nowWords(pickup, [ev('L1', 'here', '06:58')], at('06:59'))
    expect([here.title, here.step]).toEqual(['Your driver is outside', 2])
    const up = nowWords(pickup, [ev('L1', 'picked_up', '07:04')], at('07:05'))
    expect([up.title, up.step]).toEqual(['You\'re on your way', 3])
  })
  it('turns to "I haven\'t heard" 15 minutes after the time with no Here or Picked up, even after an On my way', () => {
    const tapped = [ev('L1', 'on_my_way', '06:20', { minutes: 40 })]
    expect(pickupLate(pickup, tapped, at('07:14'))).toBe(false)
    expect(pickupLate(pickup, tapped, at('07:15'))).toBe(true)
    const w = nowWords(pickup, tapped, at('07:15'))
    expect(w.title).toBe('I haven\'t heard from your driver')
    expect(w.line).toBe('No update since 06:20, and it\'s 07:15. Call first. If there\'s no answer, a person here will help.')
    expect(w.late).toBe(true)
    expect(nowWords(pickup, [], at('07:20')).line).toMatch(/^No update yet, and it's 07:20\./)
  })
  it('a later Here clears it, and an undone Here brings it back', () => {
    const o = ev('L1', 'on_my_way', '06:20', { minutes: 40 })
    const here = ev('L1', 'here', '07:16')
    expect(pickupLate(pickup, [o, here], at('07:30'))).toBe(false)
    expect(pickupLate(pickup, [o, here, ev('L1', 'undone', '07:17', { undoes: here.id })], at('07:30'))).toBe(true)
  })
  it('is never late for a stop that is not a transfer, or has no time', () => {
    expect(pickupLate(cruise, [], at('12:00'))).toBe(false)
    expect(pickupLate({ ...pickup, time: '' }, [], at('12:00'))).toBe(false)
  })
})

describe('the Now card for another stop', () => {
  it('names the stop and the place, and counts down in the last 30 minutes', () => {
    expect(nowWords(cruise, [], at('07:30'))).toMatchObject({ title: 'Island cruise', line: '09:00 at Akosombo port.', step: null })
    expect(nowWords(cruise, [], at('08:45')).title).toBe('Island cruise starts in 15 min')
    expect(nowWords(cruise, [], at('08:45')).line).toBe('Meet at Akosombo port.')
  })
  it('says what the partner tapped, and what the guest did', () => {
    expect(nowWords(cruise, [ev('L2', 'guests_arrived', '08:41')], at('08:42')).title).toBe('You\'re checked in')
    expect(nowWords(cruise, [ev('L2', 'checked_in', '08:41', { source: 'guest' })], at('08:42')).line).toBe('Dodi World knows you\'re here. Island cruise is at 09:00.')
    expect(nowWords(cruise, [ev('L2', 'boarding', '08:50')], at('08:51')).title).toBe('Island cruise: boarding now')
    expect(nowWords(cruise, [ev('L2', 'back', '11:30')], at('11:31')).title).toBe('Back from Island cruise')
  })
})

describe('which stop is current, and what comes then', () => {
  it('is the first stop not yet picked up or back, and lists the rest with the time until each', () => {
    const stops = [cruise, pickup]
    expect(currentStop(stops, [])?.lineId).toBe('L1')
    expect(thenList(stops, currentStop(stops, []), at('06:22'))).toEqual([{ lineId: 'L2', time: '09:00', label: 'Island cruise', when: 'in 2 h 38' }])
    const done = [ev('L1', 'picked_up', '07:04')]
    expect(currentStop(stops, done)?.lineId).toBe('L2')
    expect(thenList(stops, currentStop(stops, done), at('07:05'))).toEqual([])
  })
  it('orders a trip over two days by date, then time', () => {
    const lunchDay2: LiveStop = { ...cruise, lineId: 'L3', date: '2027-03-14', time: '08:00', label: 'Breakfast' }
    const stops = [lunchDay2, cruise, pickup]
    const done = [ev('L1', 'picked_up', '07:04'), ev('L2', 'back', '11:30')]
    expect(currentStop(stops, done)?.lineId).toBe('L3')
    expect(thenList(stops, currentStop(stops, []), at('06:22')).map(t => t.lineId)).toEqual(['L2', 'L3'])
  })
  it('moves on by the clock when no tap comes: the next stop has started', () => {
    const stops = [pickup, cruise]
    expect(currentStop(stops, [], at('08:59'))?.lineId).toBe('L1')
    expect(currentStop(stops, [], at('09:00'))?.lineId).toBe('L2')
    // and a late pick-up stops being the Now card once the cruise starts
    expect(currentStop(stops, [], at('09:30'))?.transfer).toBe(false)
  })
  it('puts an all-day stop after the timed ones of its day', () => {
    const allDay: LiveStop = { ...cruise, lineId: 'L9', time: '', label: 'Day pass' }
    expect(currentStop([allDay, pickup], [], at('06:00'))?.lineId).toBe('L1')
    expect(nowWords({ ...allDay }, [ev('L9', 'checked_in', '10:00', { source: 'guest' })], at('10:01')).line).toBe('Dodi World knows you\'re here.')
  })
  it('says the day is over once every stop is behind us', () => {
    const stops = [pickup, cruise]
    expect(dayOver(stops, [], at('11:59'))).toBe(false)
    expect(dayOver(stops, [], at('12:00'))).toBe(true)
    expect(dayOver(stops, [ev('L2', 'back', '11:00')], at('11:01'))).toBe(true)
    expect(dayOver([], [], at('12:00'))).toBe(false)
  })
  it('never says nothing was heard on a pick-up the host runs itself', () => {
    const own = { ...pickup, tappable: false }
    expect(pickupLate(own, [], at('08:00'))).toBe(false)
    expect(nowWords(own, [], at('06:00')).line).toBe('Your host arranges it.')
  })
  it('stays on the last stop when everything is done', () => {
    expect(currentStop([pickup, cruise], [ev('L1', 'picked_up', '07:04'), ev('L2', 'back', '11:30')])?.lineId).toBe('L2')
    expect(currentStop([], [])).toBeNull()
  })
})

describe('the live day', () => {
  it('runs from the first stop\'s date to the day after the last', () => {
    const dates = ['2027-03-13', '2027-03-14']
    expect(isLiveDay(dates, '2027-03-12')).toBe(false)
    expect(isLiveDay(dates, '2027-03-13')).toBe(true)
    expect(isLiveDay(dates, '2027-03-15')).toBe(true)
    expect(isLiveDay(dates, '2027-03-16')).toBe(false)
    expect(isLiveDay([], '2027-03-13')).toBe(false)
  })
})

describe('near the meeting place', () => {
  const port = { lat: 6.2927, lng: 0.0496 }
  it('measures metres between two places', () => {
    expect(distanceMetres(port, port)).toBe(0)
    // 0.001 degrees of latitude is about 111 m
    expect(distanceMetres(port, { lat: port.lat + 0.001, lng: port.lng })).toBe(111)
  })
  it('counts 300 m as arrived and 301 m as not', () => {
    const d = (m: number) => ({ lat: port.lat + m / 111_195, lng: port.lng })
    expect(distanceMetres(d(300), port)).toBe(300)
    expect(nearMeetingPlace(d(300), port)).toBe(true)
    expect(distanceMetres(d(301), port)).toBe(301)
    expect(nearMeetingPlace(d(301), port)).toBe(false)
  })
  it('says how far without claiming precision', () => {
    expect(farWords(2900)).toBe('about 3 km')
    expect(farWords(820)).toBe('about 800 m')
    expect(farWords(310)).toBe('about 300 m')
    expect(farWords(40)).toBe('about 100 m')
  })
})

describe('who sees the lead guest\'s number', () => {
  it('only a transfer, from 2 hours before the pick-up to 2 hours after', () => {
    expect(contactWindowOpen(pickup, at('04:59'))).toBe(false)
    expect(contactWindowOpen(pickup, at('05:00'))).toBe(true)
    expect(contactWindowOpen(pickup, at('09:00'))).toBe(true)
    expect(contactWindowOpen(pickup, at('09:01'))).toBe(false)
    expect(contactWindowOpen(cruise, at('09:00'))).toBe(false)
    expect(contactWindowOpen({ ...pickup, time: '' }, at('07:00'))).toBe(false)
  })
})

describe('a shared link', () => {
  it('stops at the end of the day after the trip\'s last day', () => {
    expect(shareEndsAt('2027-03-13')).toBe('2027-03-14T23:59:59.999Z')
    const s = { stoppedAt: null, endsAt: shareEndsAt('2027-03-13') }
    expect(shareState(s, new Date('2027-03-14T23:59:00Z'))).toBe('on')
    expect(shareState(s, new Date('2027-03-15T00:00:00Z'))).toBe('ended')
  })
  it('stopping it wins over everything', () => {
    expect(shareState({ stoppedAt: '2027-03-13T10:00:00Z', endsAt: shareEndsAt('2027-03-13') }, new Date('2027-03-13T11:00:00Z'))).toBe('stopped')
  })
})

describe('the family\'s page', () => {
  it('says where the day is in the third person, from the taps', async () => {
    const { familyHeadline, firstName, statusLabel } = await import('../../../layers/booking/shared/utils/liveDay')
    const stops = [pickup, cruise]
    expect(familyHeadline('Efua', stops, [], at('06:00')).title).toBe('Efua is being picked up at 07:00.')
    expect(familyHeadline('Efua', stops, [ev('L1', 'on_my_way', '06:20', { minutes: 40 })], at('06:22'))).toEqual({ title: 'Efua\'s driver is on the way, about 40 minutes as of 06:20.', updated: '06:20' })
    const up = ev('L1', 'picked_up', '07:04')
    expect(familyHeadline('Efua', stops, [up], at('07:30')).title).toBe('Next for Efua: Island cruise, in 1 h 30.')
    expect(familyHeadline('Efua', stops, [up, ev('L2', 'boarding', '08:50')], at('08:51')).title).toBe('Efua is boarding: Island cruise.')
    expect(familyHeadline('Efua', stops, [up, ev('L2', 'back', '11:30')], at('11:31')).title).toBe('Efua\'s day is done.')
    // No taps at all: the clock still moves it on, and ends it 3 hours after the last stop starts
    expect(familyHeadline('Efua', stops, [], at('09:10')).title).toBe('Efua is at Island cruise.')
    expect(familyHeadline('Efua', stops, [], at('12:00')).title).toBe('Efua\'s day is done.')
    expect(familyHeadline('Efua', [], [], at('06:00')).title).toBe('Efua\'s day hasn\'t started yet.')
    expect(firstName('  Efua Mensah ')).toBe('Efua')
    expect(firstName('')).toBe('Your traveller')
    expect(statusLabel('on_my_way', 40)).toBe('On the way, about 40 min')
    expect(statusLabel(null)).toBeNull()
  })
})

describe('System → Reminders sets late, near and the day\'s end (#660, D274)', () => {
  const t = { lateMinutes: 30, nearMetres: 1000, endHours: 1 }
  it('a pick-up is late after the set minutes', () => {
    expect(pickupLate(pickup, [], at('07:15'), t)).toBe(false)
    expect(pickupLate(pickup, [], at('07:30'), t)).toBe(true)
    expect(nowWords(pickup, [], at('07:20'), t).late).toBe(false)
    expect(nowWords(pickup, [], at('07:30'), t).late).toBe(true)
  })
  it('the day ends the set hours after the last stop starts', () => {
    expect(dayOver([pickup, cruise], [], at('09:59'), t)).toBe(false)
    expect(dayOver([pickup, cruise], [], at('10:00'), t)).toBe(true)
  })
  it('a phone within the set metres has arrived', () => {
    const port = { lat: 6.2927, lng: 0.0496 }
    const d = (m: number) => ({ lat: port.lat + m / 111_195, lng: port.lng })
    expect(nearMeetingPlace(d(900), port, t)).toBe(true)
    expect(nearMeetingPlace(d(1001), port, t)).toBe(false)
  })
})
