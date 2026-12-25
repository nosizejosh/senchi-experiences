/** The trip card (#287, D66): stops, meeting point and the words shared */
import { describe, expect, it } from 'vitest'
import { layoutDay } from '../../../layers/catalogue/shared/utils/dayLayout'
import { groupDayLines, linesToLayout, meetPoint, sharedLink, shareText, TRIP_STATUSES, tripStops, tripTitle } from '../../../layers/booking/shared/utils/tripCard'

const day = layoutDay([
  { product: 'cruise', label: 'Island cruise on the Volta', kind: 'experience', durationMinutes: 300, at: '09:00', day: 0 },
  { product: 'lunch', label: 'Riverside lunch', kind: 'meal', durationMinutes: 90, day: 0 }
])

describe('trip card', () => {
  it('has a card only once booked', () => {
    expect([...TRIP_STATUSES].sort()).toEqual(['awaiting_partner', 'balance_due', 'completed', 'confirmed', 'paid'])
    expect(TRIP_STATUSES.has('awaiting_payment')).toBe(false)
  })
  it('lists the stops with their dates and meeting points', () => {
    const s = tripStops(day, '2027-03-13', { cruise: 'Dodi World jetty, Akosombo', lunch: null })
    expect(s.map(x => [x.time, x.label, x.date, x.place])).toEqual([
      ['09:00', 'Island cruise on the Volta', '2027-03-13', 'Dodi World jetty, Akosombo'],
      ['14:30', 'Riverside lunch', '2027-03-13', null]
    ])
    expect(meetPoint(s)).toEqual({ time: '08:45', place: 'Dodi World jetty, Akosombo', pickup: false })
  })
  it('meets at the pick-up when there is a transfer', () => {
    const withCar = layoutDay([
      { product: 'car', label: 'Return transfer from Accra', kind: 'transfer', durationMinutes: null, day: 0 },
      { product: 'cruise', label: 'Island cruise on the Volta', kind: 'experience', durationMinutes: 300, day: 0 }
    ])
    const s = tripStops(withCar, '2027-03-13', {})
    expect(meetPoint(s)).toEqual({ time: '07:00', place: null, pickup: true })
    expect(meetPoint([])).toBeNull()
  })
  it('writes the share with the link inside the text', () => {
    const s = tripStops(day, '2027-03-13', { cruise: 'Dodi World jetty, Akosombo' })
    const url = sharedLink('https://senchi.example', '/t/SNCH-7KQ2MD.abc')
    expect(url).toBe('https://senchi.example/t/SNCH-7KQ2MD.abc?utm_source=whatsapp&utm_campaign=group-plan')
    expect(shareText({ title: tripTitle({ title: null, occasion: 'Anniversary or birthday' }), invite: 'Mark the date by the water.', dateWords: 'Saturday 13 March', stops: s, url })).toBe([
      'Anniversary or birthday, Saturday 13 March',
      'Mark the date by the water.',
      'Island cruise on the Volta at 09:00, Riverside lunch at 14:30.',
      'Meet at 08:45 at Dodi World jetty, Akosombo.',
      `The plan: ${url}`
    ].join('\n'))
    expect(tripTitle({ title: 'Kojo\'s 30th by the Volta', occasion: 'x' })).toBe('Kojo\'s 30th by the Volta')
  })
})

describe('a booked day on the group\'s own page (#753)', () => {
  const line = (slug: string, day: number, startTime: string | null, kind: 'experience' | 'stay_night' | 'transfer', arrival?: { at: string, out?: boolean, nextDay?: boolean }) => ({ slug, label: slug, day, startTime, kind, durationMinutes: 60, arrival: arrival ?? null })
  it('meets every flight in one stop and never says when one lands (D298)', () => {
    const lines = [line('car-in', 1, '19:35', 'transfer', { at: '19:35' }), line('car-in', 0, '08:10', 'transfer', { at: '08:10' }), line('cruise', 0, '14:00', 'experience')]
    const got = groupDayLines(lines)
    expect(got.map(l => [l.slug, l.day, l.startTime, l.arrival])).toEqual([['car-in', 0, null, null], ['cruise', 0, '14:00', null]])
    expect(JSON.stringify(layoutDay(linesToLayout(got)))).not.toMatch(/08:10|19:35/)
  })
  it('goes home by the first car', () => {
    const got = groupDayLines([line('car-out', 1, '15:00', 'transfer', { at: '21:00', out: true }), line('car-out', 1, '09:30', 'transfer', { at: '14:00', out: true })])
    expect(got.map(l => l.startTime)).toEqual(['09:30'])
  })
  it('lists a stay once when a weather change added a night, and other stops as they are', () => {
    const got = groupDayLines([line('flat', 0, '14:00', 'stay_night'), line('cruise', 2, '09:00', 'experience'), line('flat', 1, '', 'stay_night')])
    expect(got.map(l => [l.slug, l.day])).toEqual([['flat', 0], ['cruise', 2]])
  })
})
