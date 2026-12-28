import { describe, expect, it } from 'vitest'
import { townsOf, townWords, type PlacedStop } from '../../../layers/groups/shared/utils/townsOf'
import { ROAD_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'

/** The town a shared plan's link names (#1198) */
const at = (lat: number | null, lng: number | null, kind = 'experience'): PlacedStop => ({ kind, lat, lng })
const AKOSOMBO = at(6.2959, 0.051)
const SENCHI = at(6.21, 0.08, 'stay_night')
const ABURI = at(5.848, -0.174)
const AIRPORT = at(5.6052, -0.1668, 'transfer')
const words = (...stops: PlacedStop[]) => townWords(townsOf(stops, ROAD_DEFAULTS.outKm))

describe('the town a shared plan is in (#1198)', () => {
  it('one town once, however many stops are in it', () => {
    expect(words(AKOSOMBO)).toBe('Akosombo')
    expect(words(AKOSOMBO, AKOSOMBO)).toBe('Akosombo')
  })

  it('two towns in the day\'s order, and more than two say so', () => {
    expect(words(AKOSOMBO, SENCHI)).toBe('Akosombo and Senchi')
    expect(words(SENCHI, AKOSOMBO)).toBe('Senchi and Akosombo')
    expect(words(ABURI, AKOSOMBO, SENCHI)).toBe('Aburi, Akosombo and more')
  })

  it('a ride is never where the trip is', () => {
    expect(words(AIRPORT, SENCHI)).toBe('Senchi')
    expect(words(AIRPORT)).toBeNull()
  })

  it('no place, or one far from any town we know, names nothing', () => {
    expect(words()).toBeNull()
    expect(words(at(null, null))).toBeNull()
    expect(words(at(7.6, -0.5))).toBeNull()
    expect(words(at(null, null), AKOSOMBO)).toBe('Akosombo')
  })
})
