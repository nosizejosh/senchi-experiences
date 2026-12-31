/** A trip's To and From, and stays gathered around a place (#1270, D470) */
import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PLACE_RULES } from '../../../layers/catalogue/shared/utils/placeRules'
import { PLACES_OFF } from '../../../layers/catalogue/shared/utils/places'
import { DEFAULT_TO, fromWords, nearestStays, reachFor, reachSteps, reachWords, staysByTown, toName, toWords, travelLine } from '../../../layers/catalogue/shared/utils/tripPlace'
import { keptPlace, shownMinutes, startPlace, travelMinutes, type NearFrom } from '../../../layers/catalogue/shared/utils/nearYou'
import { PLACE_BEING_TYPED } from '../../../layers/themes/shared/utils/placeTyped'
import { DAY_DEFAULTS, ROAD_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'
import { fromTown, TOWNS } from '../../../layers/catalogue/app/lib/ghanaTowns'

const town = (n: string) => fromTown(TOWNS.find(t => t.name === n)!)
const [akosombo, kumasi, accra] = ['Akosombo', 'Kumasi', 'Accra'].map(town) as [NearFrom, NearFrom, NearFrom]
const flat = { slug: 'f2', town: 'Senchi', place: { lat: 6.21, lng: 0.08 } }
const chalet = { slug: 'chalet', town: 'Akosombo', place: { lat: 6.296, lng: 0.051 } }
const lost = { slug: 'lost', town: null, place: null }
const all = [flat, chalet, lost]

describe('a card\'s one line of travel', () => {
  const line = (x: typeof flat, to: NearFrom | null, from: NearFrom | null) => travelLine(x, to, from, ROAD_DEFAULTS)
  it('the town, and how far once I know where they start', () => {
    expect(line(flat, null, null)).toBe('Senchi')
    expect(line(flat, null, accra)).toBe('Senchi, about 1 h 30 from Accra')
    expect(line(flat, null, { ...accra, found: true })).toBe('Senchi, about 1 h 30 from you')
    expect(line({ ...flat, town: null as never }, null, accra)).toBe('about 1 h 30 from Accra')
  })
  it('near what they chose, once they have', () => {
    expect(line(chalet, akosombo, accra)).toBe('in Akosombo')
    expect(line(flat, akosombo, accra)).toBe('about 20 min from Akosombo')
    expect(line(lost as never, akosombo, accra)).toBeNull()
    expect(toWords({ town: 'Atimpoku' }, { slug: null, name: 'Volta Hotel', lat: 6.3, lng: 0.05, spot: true }, 2)).toBe('right by Volta Hotel')
  })
  it('a map company\'s minutes stand in for ours, by slug', () => {
    expect(travelLine(flat, null, accra, ROAD_DEFAULTS, { from: { f2: 131 } })).toBe('Senchi, about 2 h 10 from Accra')
    expect(travelLine(flat, akosombo, accra, ROAD_DEFAULTS, { to: { f2: 14 }, from: { f2: 92 } })).toBe('about 15 min from Akosombo')
  })
  it('the default is one place\'s words', () => {
    expect(toName(null)).toBe(DEFAULT_TO.name)
    expect(toName(akosombo)).toBe('Akosombo')
    expect(fromWords(startPlace('kotoka-airport') as NearFrom)).toBe('from Kotoka airport')
  })
})

describe('stays by town', () => {
  const by = (to: NearFrom, within: number) => staysByTown(all, to, ROAD_DEFAULTS, within)
  it('the town chosen first, then down the road; one with no place is counted, not shown', () => {
    const { towns, unplaced } = by(akosombo, 30)
    expect(towns.map(t => [t.town, t.own, t.stays.map(s => s.slug)])).toEqual([['Akosombo', true, ['chalet']], ['Senchi', false, ['f2']]])
    expect(unplaced).toBe(1)
  })
  it('the limit is held against the minutes shown', () => {
    expect(by(akosombo, 20).towns.map(t => t.town)).toEqual(['Akosombo', 'Senchi'])
    expect(by(akosombo, 15).towns.map(t => t.town)).toEqual(['Akosombo'])
  })
  it('looks as near as shows something, and no further than the setting', () => {
    expect(reachSteps(120)).toEqual([30, 60, 120])
    expect(reachSteps(30)).toEqual([30])
    expect(reachSteps(90)).toEqual([30, 60, 90])
    expect(reachFor(all, akosombo, ROAD_DEFAULTS)).toBe(30)
    expect(reachFor(all, accra, ROAD_DEFAULTS)).toBe(120)
    expect(reachFor(all, kumasi, ROAD_DEFAULTS)).toBe(120)
    expect([30, 60, 90, 120].map(reachWords)).toEqual(['30 min', '1 h', '1 h 30', '2 h'])
  })
  it('nothing in reach: the nearest town that has one', () => {
    expect(by(kumasi, 120).towns).toEqual([])
    expect(nearestStays(all, kumasi, ROAD_DEFAULTS)?.town).toBe('Akosombo')
    expect(nearestStays([lost], kumasi, ROAD_DEFAULTS)).toBeNull()
  })
})

it('a place chosen comes back from the phone as it was; anything else is nothing', () => {
  for (const p of [akosombo, kumasi]) expect(keptPlace(JSON.stringify(p))).toEqual(p)
  for (const raw of [null, '', 'x', '{}', '{"name":"London","lat":51.5,"lng":-0.12}']) expect(keptPlace(raw)).toBeNull()
})

it('a place being typed: after near, in, to or from, and three letters', () => {
  const typed = (s: string) => PLACE_BEING_TYPED.exec(s)?.[1] ?? null
  expect(typed('A quiet weekend near Ako')).toBe('Ako')
  expect(typed('from cape co')).toBe('cape co')
  expect(typed('near Akosombo')).toBe('Akosombo')
  // A place of ours can have a longer name, with "the" before it (#1321)
  expect(typed('near the Royal Sen')).toBe('Royal Sen')
  expect(typed('at Afrikiko’s river gar')).toBe('Afrikiko’s river gar')
  // The last place said is the one being typed
  for (const s of ['from Kumasi to Ako', 'weekend in Accra near Ako', 'in May near Ako', 'from Boti Falls to Ako']) expect(typed(s), s).toBe('Ako')
  for (const s of ['A quiet weekend', 'near Ak', 'near', 'dinner for two', 'near 14 High Street']) expect(typed(s), s).toBeNull()
})

describe('a place stays on the phone unless a map company was chosen, and named to the guest (D382, D467, D470)', () => {
  it('nobody is chosen until a sys-admin does it, with two-step sign-in', () => {
    expect(PLACE_RULES.defaults.provider).toBe('builtin')
    expect(PLACES_OFF.on).toBe(false)
  })
  it('only the two composables that ask first may send one', () => {
    const files = globSync('{app,layers/*/app}/**/*.{vue,ts}').filter(f => /\/api\/places['"`]/.test(readFileSync(f, 'utf8'))).map(f => f.split('/').at(-1)).sort()
    expect(files).toEqual(['usePlaceSearch.ts', 'useRoadTimes.ts'])
    for (const f of files) expect(readFileSync(`layers/catalogue/app/composables/${f}`, 'utf8')).toContain('places().on')
  })
  it('where they are going is never handed to either of them, whoever is chosen', () => {
    const code = globSync('{app,layers/*/app}/**/*.vue').map(f => ({ f: f.split('/').at(-1)!, s: readFileSync(f, 'utf8') }))
    const roads = code.flatMap(({ f, s }) => [...s.matchAll(/useRoadTimes\((\w+)/g)].map(m => `${f} ${m[1]}`))
    expect(roads.sort()).toEqual(['StaysHome.vue from', '[slug].vue from', 'index.vue from'])
    const fields = code.flatMap(({ f, s }) => [...s.matchAll(/<PlaceField[^>]*?:places="([^"]+)"/g)].map(m => `${f}: ${m[1]}`))
    expect(fields.sort()).toEqual(['NearYouSheet.vue: places', 'TellMeHeard.vue: open === \'to\' ? PLACES_OFF : rules.places', 'WhenWhoSheet.vue: PLACES_OFF'])
  })
})

it('a day with nothing on the map takes the time every other page gives for Senchi (D470)', () => {
  // Josh, 31 December: "it does really take 90 mins"
  expect(DAY_DEFAULTS.driveMinutes).toBe(90)
  expect(DAY_DEFAULTS.driveMinutes).toBe(shownMinutes(travelMinutes(accra, town('Senchi'), ROAD_DEFAULTS)))
})
