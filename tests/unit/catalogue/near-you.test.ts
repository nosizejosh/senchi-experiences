import { describe, expect, it } from 'vitest'
import { byTravel, clockWords, hoursFromGhana, roundSpot, startPlace, straightKm, travelBand, travelMinutes, travelWords } from '../../../layers/catalogue/shared/utils/nearYou'

const senchi = { lat: 6.2546, lng: 0.0839 }
const akosombo = { lat: 6.2959, lng: 0.051 }

describe('travel time (D182)', () => {
  it('Accra to Senchi is about 1 h 50 by road; Koforidua about 1 h; Kumasi over 4 hours', () => {
    expect(Math.round(straightKm(startPlace('accra')!, senchi))).toBe(78)
    expect(travelMinutes(startPlace('accra')!, senchi)).toBe(112)
    expect(travelWords(travelMinutes(startPlace('accra')!, senchi))).toBe('about 1 h 50')
    expect(travelWords(travelMinutes(startPlace('koforidua')!, senchi))).toBe('about 1 h')
    expect(travelMinutes(startPlace('kumasi')!, senchi)).toBe(263)
  })
  it('from Senchi to Akosombo is short; the same spot is right here', () => {
    expect(travelWords(travelMinutes(senchi, akosombo))).toBe('about 20 min')
    expect(travelWords(travelMinutes(senchi, senchi))).toBe('right here')
  })
  it('words round to 5 minutes under an hour and 10 above', () => {
    expect(travelWords(23)).toBe('about 25 min')
    expect(travelWords(64)).toBe('about 1 h')
    expect(travelWords(116)).toBe('about 2 h')
    expect(travelWords(263)).toBe('about 4 h 20')
  })
})

describe('bands', () => {
  it('under 1 hour, 1 to 2, 2 to 3, and a night for a stay or anything further', () => {
    expect([30, 60, 120, 121, 180, 181].map(m => travelBand(m, 'experience'))).toEqual(['hour', 'two', 'two', 'three', 'three', 'night'])
    expect(travelBand(20, 'stay_night')).toBe('night')
  })
})

describe('byTravel', () => {
  it('closest first; things with no place last, in their order', () => {
    const items = [{ slug: 'a', place: null }, { slug: 'cruise', place: akosombo }, { slug: 'b', place: null }, { slug: 'lunch', place: senchi }]
    expect(byTravel(items, startPlace('accra')!).map(x => [x.slug, x.minutes])).toEqual([['lunch', 112], ['cruise', 116], ['a', null], ['b', null]])
  })
})

describe('roundSpot', () => {
  it('keeps a phone\'s spot to about a kilometre, and refuses what isn\'t a place', () => {
    expect(roundSpot(5.60371234, -0.18698)).toEqual({ lat: 5.6, lng: -0.19 })
    expect(roundSpot('x', 1)).toBeNull()
    expect(roundSpot(91, 0)).toBeNull()
  })
})

describe('clocks', () => {
  it('London is GMT in December and an hour ahead in April; New York behind', () => {
    expect(hoursFromGhana('Europe/London', new Date('2026-12-16T12:00:00Z'))).toBe(0)
    expect(hoursFromGhana('Europe/London', new Date('2027-04-09T12:00:00Z'))).toBe(1)
    expect(hoursFromGhana('America/New_York', new Date('2027-04-09T12:00:00Z'))).toBe(-4)
    expect(hoursFromGhana('Asia/Kolkata', new Date('2027-04-09T22:00:00Z'))).toBe(5.5)
    expect(hoursFromGhana('Not/AZone', new Date())).toBe(0)
  })
  it('says ahead or behind, nothing when it\'s the same', () => {
    expect(clockWords('London', 1)).toBe('London is 1 hour ahead')
    expect(clockWords('New York', -4)).toBe('New York is 4 hours behind')
    expect(clockWords('Accra', 0)).toBeNull()
  })
})
