import { describe, expect, it } from 'vitest'
import { onlyTown, townsOf, townWords, type PlacedStop } from '../../../layers/groups/shared/utils/townsOf'
import { ROAD_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'

/** The town a shared plan's link names (#1198) */
const at = (lat: number | null, lng: number | null, kind = 'experience'): PlacedStop => ({ kind, lat, lng })
const AKOSOMBO = at(6.2959, 0.051)
const SENCHI = at(6.21, 0.08, 'stay_night')
const ABURI = at(5.848, -0.174)
const AIRPORT = at(5.6052, -0.1668, 'transfer')
const words = (...stops: PlacedStop[]) => townWords(townsOf(stops, ROAD_DEFAULTS))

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

  it('Accra is Accra, not Osu or Dome, as far as System → Planner says', () => {
    const OSU = at(5.557, -0.186)
    const DOME = at(5.65, -0.236)
    expect(words(OSU, DOME)).toBe('Accra')
    expect(words(OSU, AKOSOMBO)).toBe('Accra and Akosombo')
    expect(townsOf([at(5.7, -0.302)], { outKm: 5, accraKm: 5 })).toEqual(['Pokuase'])
  })

  it('how near counts is the setting\'s', () => {
    const near = at(6.26, 0.051) // 4 km from Akosombo
    expect(townsOf([near], { ...ROAD_DEFAULTS, outKm: 5 })).toHaveLength(1)
    expect(townsOf([near], { ...ROAD_DEFAULTS, outKm: 1 })).toEqual([])
  })

  it('a host\'s one town: every listing on the map in it, rides aside', () => {
    expect(onlyTown([ABURI, ABURI, AIRPORT, at(null, null)], ROAD_DEFAULTS)).toBe('Aburi')
    expect(onlyTown([ABURI, SENCHI], ROAD_DEFAULTS)).toBeNull()
    expect(onlyTown([ABURI, at(7.6, -0.5)], ROAD_DEFAULTS)).toBeNull()
    expect(onlyTown([], ROAD_DEFAULTS)).toBeNull()
  })
})
