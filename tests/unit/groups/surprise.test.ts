import { describe, expect, it } from 'vitest'
import { checkSurprise, setClue, surpriseCountdown, surpriseOpensAt, surpriseView, type GroupSurprise } from '../../../layers/groups/shared/utils/surprise'

const base: GroupSurprise = { forName: 'Kojo', tease: 'Keep Saturday free.', wear: 'Dress for the water', showDate: true, showPickup: true, reveal: 'each', opened: [], clues: { 'riverside-dinner': 'You\'ll want to be hungry' } }
const trip = {
  date: '2027-03-13',
  pickup: '08:00',
  stops: [
    { product: 'accra-transfer', time: '08:00', date: '2027-03-13', label: 'Pick-up in Accra', place: null },
    { product: 'island-cruise', time: '14:00', date: '2027-03-13', label: 'Island cruise on the Volta', place: 'Akosombo port' },
    { product: 'riverside-dinner', time: '19:15', date: '2027-03-13', label: 'Riverside dinner', place: 'Afrikiko' }
  ]
}
const at = (iso: string) => new Date(iso)

describe('checkSurprise (D180)', () => {
  it('takes the organisers\' words, trimmed, and keeps what was opened and the clues', () => {
    const s = checkSurprise({ forName: '  Kojo ', tease: ' Keep   Saturday free. ', wear: '', reveal: 'each' }, base)
    expect(s).toEqual({ forName: 'Kojo', tease: 'Keep Saturday free.', showDate: true, showPickup: true, reveal: 'each', opened: [], clues: base.clues })
  })
  it('refuses a missing name, an empty or long teaser, a long wear line and a bad reveal time', () => {
    expect(checkSurprise({ forName: '', tease: 'x' }, null)).toMatch(/first name/)
    expect(checkSurprise({ forName: 'K', tease: ' ' }, null)).toMatch(/120 characters/)
    expect(checkSurprise({ forName: 'K', tease: 'x'.repeat(121) }, null)).toMatch(/120 characters/)
    expect(checkSurprise({ forName: 'K', tease: 'x', wear: 'w'.repeat(61) }, null)).toMatch(/60 characters/)
    expect(checkSurprise({ forName: 'K', tease: 'x', reveal: 'all', revealTime: '25:00' }, null)).toMatch(/HH:MM/)
    expect(checkSurprise({ forName: 'K', tease: 'x', reveal: 'sometimes' }, null)).toMatch(/revealed/)
  })
  it('keeps a reveal time only for all at once', () => {
    expect(checkSurprise({ forName: 'K', tease: 'x', reveal: 'all', revealTime: '13:00' }, null)).toMatchObject({ reveal: 'all', revealTime: '13:00' })
    expect(checkSurprise({ forName: 'K', tease: 'x', reveal: 'each', revealTime: '13:00' }, null)).not.toHaveProperty('revealTime')
  })
})

describe('setClue', () => {
  it('sets, replaces and takes away a clue; refuses one over 80 characters', () => {
    expect(setClue({}, 'island-cruise', ' Bring sunglasses ')).toEqual({ 'island-cruise': 'Bring sunglasses' })
    expect(setClue({ 'island-cruise': 'a' }, 'island-cruise', '')).toEqual({})
    expect(setClue({}, 'island-cruise', 'x'.repeat(81))).toMatch(/80 characters/)
  })
})

describe('surpriseOpensAt', () => {
  it('is 30 minutes before the stop in Ghana time, or the reveal time for all at once', () => {
    expect(surpriseOpensAt(base, '2027-03-13', '14:00', '2027-03-13')).toBe('2027-03-13T13:30:00.000Z')
    expect(surpriseOpensAt(base, '2027-03-13', '00:10', '2027-03-13')).toBe('2027-03-12T23:40:00.000Z')
    // System → Groups and split payment's minutes (#662, D276)
    expect(surpriseOpensAt(base, '2027-03-13', '14:00', '2027-03-13', 90)).toBe('2027-03-13T12:30:00.000Z')
    expect(surpriseOpensAt(base, '2027-03-13', '14:00', '2027-03-13', 0)).toBe('2027-03-13T14:00:00.000Z')
    expect(surpriseOpensAt({ ...base, reveal: 'all', revealTime: '12:00' }, '2027-03-14', '09:00', '2027-03-13')).toBe('2027-03-13T12:00:00.000Z')
    expect(surpriseOpensAt({ ...base, reveal: 'all' }, '2027-03-13', '09:00', '2027-03-13')).toBeNull()
  })
})

describe('surpriseView (D180)', () => {
  it('before the day: the teaser, date, pick-up and countdown only, and no stops at all', () => {
    const v = surpriseView(base, trip, at('2027-03-10T09:00:00Z'))
    expect(v).toEqual({ forName: 'Kojo', tease: 'Keep Saturday free.', wear: 'Dress for the water', date: '2027-03-13', pickup: '08:00', startsAt: '2027-03-13T08:00:00.000Z', onTheDay: false, stops: [] })
  })
  it('hides the date and the pick-up when the organisers say so', () => {
    const v = surpriseView({ ...base, showDate: false, showPickup: false }, trip, at('2027-03-10T09:00:00Z'))
    expect([v.date, v.pickup, v.startsAt]).toEqual([null, null, null])
  })
  it('on the day: a stop opens 30 minutes before it starts; sealed ones give only when and the clue', () => {
    const v = surpriseView(base, trip, at('2027-03-13T13:40:00Z'))
    expect(v.onTheDay).toBe(true)
    expect(v.stops).toEqual([
      { open: true, time: '08:00', date: '2027-03-13', label: 'Pick-up in Accra', place: null },
      { open: true, time: '14:00', date: '2027-03-13', label: 'Island cruise on the Volta', place: 'Akosombo port' },
      { open: false, opensAt: '2027-03-13T18:45:00.000Z', clue: 'You\'ll want to be hungry' }
    ])
    expect(JSON.stringify(surpriseView(base, trip, at('2027-03-13T13:29:00Z')).stops[1])).not.toContain('cruise')
  })
  it('an organiser can open one stop, or all, early', () => {
    expect(surpriseView({ ...base, opened: ['riverside-dinner'] }, trip, at('2027-03-13T06:00:00Z')).stops.map(s => s.open)).toEqual([false, false, true])
    expect(surpriseView({ ...base, opened: ['all'] }, trip, at('2027-03-13T06:00:00Z')).stops.every(s => s.open)).toBe(true)
  })
  it('all at once: everything opens at the reveal time, and stays sealed with no time when none is set', () => {
    const all = { ...base, reveal: 'all' as const, revealTime: '12:00' }
    expect(surpriseView(all, trip, at('2027-03-13T11:59:00Z')).stops.map(s => s.open)).toEqual([false, false, false])
    expect(surpriseView(all, trip, at('2027-03-13T12:00:00Z')).stops.every(s => s.open)).toBe(true)
    expect(surpriseView({ ...all, revealTime: undefined }, trip, at('2027-03-13T22:00:00Z')).stops[0]).toEqual({ open: false, opensAt: null, clue: null })
  })
  it('opens everything once the trip is over', () => {
    expect(surpriseView({ ...base, reveal: 'all' }, trip, at('2027-03-14T00:00:00Z')).stops.every(s => s.open)).toBe(true)
  })
})

describe('surpriseCountdown', () => {
  it('counts days, hours and minutes, and stops at zero', () => {
    expect(surpriseCountdown('2027-03-13T08:00:00.000Z', Date.parse('2027-03-10T17:59:30Z'))).toEqual({ days: 2, hours: 14, minutes: 0 })
    expect(surpriseCountdown('2027-03-13T08:00:00.000Z', Date.parse('2027-03-14T00:00:00Z'))).toEqual({ days: 0, hours: 0, minutes: 0 })
  })
})
