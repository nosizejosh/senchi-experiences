/** The /stays/near pages and which of them search engines are told about (#1270, D469) */
import { describe, expect, it } from 'vitest'
import { listedPlaces, stayPlaces, staysFrom } from '../../../layers/catalogue/server/utils/staysNear'
import { ROAD_DEFAULTS as road } from '../../../layers/catalogue/shared/utils/plannerDefaults'

const records = [
  { slug: 'f2', kind: 'stay_night', lat: 6.21, lng: 0.08 },
  { slug: 'chalet', kind: 'stay_night', lat: 6.2959, lng: 0.051 },
  { slug: 'lost', kind: 'stay_night', lat: null, lng: null },
  { slug: 'cruise', kind: 'experience', lat: 6.6885, lng: -1.6244 }
]
const names = (l: Array<{ name: string }>) => l.map(p => p.name)

describe('stays near a place', () => {
  it('has a page for each town with a stay and each place to start from', () => {
    expect(names(stayPlaces(records, road))).toEqual(expect.arrayContaining(['Senchi', 'Akosombo', 'Accra', 'Kumasi']))
    expect(stayPlaces(records.slice(2), road)).toEqual([])
  })
  it('lists only those with a stay within reach: Kumasi is about 3 h 50 from the nearest', () => {
    expect(names(listedPlaces(records, road))).toEqual(expect.arrayContaining(['Senchi', 'Akosombo', 'Accra']))
    expect(names(listedPlaces(records, road))).not.toContain('Kumasi')
    expect(names(listedPlaces(records, { ...road, reachMinutes: 360 }))).toContain('Kumasi')
  })
  it('nearest first, its own town at nought', () => {
    const at = (n: string) => stayPlaces(records, road).find(p => p.name === n)!
    expect(staysFrom(records, at('Akosombo'), road).map(s => [s.stay.slug, s.minutes])).toEqual([['chalet', 0], ['f2', 20]])
  })
})
