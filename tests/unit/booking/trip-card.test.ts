/** The trip card (#287, D66): stops, meeting point and the words shared */
import { describe, expect, it } from 'vitest'
import { layoutDay } from '../../../layers/catalogue/shared/utils/dayLayout'
import { meetPoint, sharedLink, shareText, TRIP_STATUSES, tripStops, tripTitle } from '../../../layers/booking/shared/utils/tripCard'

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
