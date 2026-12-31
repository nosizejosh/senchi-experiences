/** Where to sleep, by the day's stops (#1270, D470) */
import { describe, expect, it } from 'vitest'
import { asksForBed, fromStops, legWords, nearerTo, nearScore, nearWords, stopNoun, stopsApart, stopsToBeNear } from '../../../layers/catalogue/shared/utils/nearStops'
import { ROAD_DEFAULTS as road } from '../../../layers/catalogue/shared/utils/plannerDefaults'

const senchi = { lat: 6.221, lng: 0.087 }
const akosombo = { lat: 6.2959, lng: 0.051 }
const flat = { lat: 6.21, lng: 0.08 }
const day = stopsToBeNear([
  { product: 'tr', label: 'Return transfer from Accra', kind: 'transfer', place: { lat: 5.6, lng: -0.19 } },
  { product: 'cr', label: 'Island cruise on the Volta', kind: 'experience', place: akosombo, town: 'Akosombo' },
  { product: 'ck', label: 'Birthday cake', kind: 'add_on', place: senchi },
  { product: 'di', label: 'Riverside dinner', kind: 'meal', place: senchi, town: 'Senchi' },
  { product: 'lu', label: 'Riverside lunch', kind: 'meal', place: senchi, town: 'Senchi' },
  { product: 'no', label: 'Somewhere', kind: 'experience', place: null },
  { product: 'st', label: 'F2', kind: 'stay_night', place: flat }
])

describe('the stops to be near', () => {
  it('what they do and eat, each spot once', () => {
    expect(day.map(s => s.noun)).toEqual(['the cruise', 'dinner'])
  })
  it('names a stop as a person would', () => {
    expect(['Celebratory riverside lunch', 'Guided gorge walk', 'Dodi Island cruise', 'Pottery with Ama'].map(stopNoun)).toEqual(['lunch', 'the walk', 'the cruise', 'the pottery with Ama'])
  })
})

it('says how near a stay is, the closest first', () => {
  expect(nearWords(flat, day, road)).toBe('10 min from dinner and 20 min from the cruise')
  expect(nearWords(senchi, day, road)).toBe('right by dinner and 20 min from the cruise')
  expect(nearWords(null, day, road)).toBeNull()
  expect(nearWords(flat, [], road)).toBeNull()
  expect(fromStops(akosombo, day, road)[0]).toEqual({ noun: 'the cruise', minutes: 0 })
  expect(nearScore(senchi, day, road)).toBeLessThan(nearScore(flat, day, road))
  expect(nearScore(null, day, road)).toBe(Infinity)
})
it('says how far apart the stops are', () => {
  expect(stopsApart(day, road)).toEqual({ legs: [20], words: 'Your stops are 20 min apart, so a bed near one is close to both.' })
  expect(stopsApart(day.slice(0, 1), road)).toBeNull()
  const far = [...day, { product: 'k', noun: 'the show', place: { lat: 6.69, lng: -1.62 }, town: 'Kumasi' }]
  expect(stopsApart(far, road)!.words).toMatch(/^Your stops are up to \d h \d+ apart\. The beds nearest all of them come first\.$/)
})
it('a leg between towns, and none within one', () => {
  const [cruise, dinner] = [{ place: akosombo, town: 'Akosombo' }, { place: senchi, town: 'Senchi' }]
  expect(legWords(cruise, dinner, road)).toEqual({ words: 'About 20 min to Senchi', minutes: 20 })
  expect(legWords(dinner, { place: flat, town: 'Senchi' }, road)).toBeNull()
  expect(legWords(cruise, { place: null, town: 'Senchi' }, road)).toBeNull()
})
it('hears "somewhere closer to the cruise", and nothing else', () => {
  const stays = [{ place: flat, town: 'Senchi' }, { place: akosombo, town: 'Akosombo' }]
  expect(nearerTo('Somewhere closer to the cruise', day, stays)).toEqual({ words: 'the cruise', place: akosombo })
  expect(nearerTo('a bed near dinner please', day, stays)?.words).toBe('dinner')
  expect(nearerTo('sleep near Akosombo', day, stays)?.words).toBe('Akosombo')
  for (const s of ['add lunch near the cruise', 'skip the dinner near Senchi', 'move dinner closer to the cruise', 'Add a massage somewhere near Akosombo', 'a boat trip near Akosombo']) expect(asksForBed(s), s).toBe(false)
  for (const s of ['Somewhere closer to the cruise', 'a bed near dinner please', 'sleep near Akosombo', 'closer please', 'add a room near the cruise', 'a place near Senchi']) expect(asksForBed(s), s).toBe(true)
  for (const s of ['Move lunch to 3pm', 'skip the cruise', 'closer to the moon', 'a boat cruise, then lunch', 'quiet, on a budget']) expect(nearerTo(s, day, stays), s).toBeNull()
})
