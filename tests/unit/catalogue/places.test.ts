/**
 * Places and roads behind one door (#1270), and `near` on the public API and
 * the MCP tools (D469). The built-in service answers as the /near pages do.
 */
import { describe, expect, it } from 'vitest'
import { builtinPlaces } from '../../../layers/catalogue/server/services/places/builtin'
import type { PlaceService } from '../../../layers/catalogue/server/services/places/types'
import { openApiSpec, v1Near } from '../../../layers/catalogue/shared/utils/apiV1'
import { asksNear, byRoad, readNear } from '../../../layers/catalogue/server/utils/nearQuery'
import { START_PLACES } from '../../../layers/catalogue/shared/utils/nearYou'
import { ROAD_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'

const places = builtinPlaces(ROAD_DEFAULTS)
const ACCRA = { lat: 5.6037, lng: -0.187 }
const SENCHI = { lat: 6.221, lng: 0.087 }
const refusal = (q: object) => readNear(q, places).then(() => 'no refusal', (e: { statusCode: number, statusMessage: string }) => `${e.statusCode} ${e.statusMessage}`)

describe('the built-in place service', () => {
  it('a starting place has the exact point its /near page counts from', async () => {
    for (const s of START_PLACES) expect(await places.locate(s.slug)).toMatchObject({ id: s.slug, name: s.name, lat: s.lat, lng: s.lng })
  })
  it('every suggestion can be found again by its id', async () => {
    for (const typed of ['a', 'k', 'cape', 'tema', 'kotoka']) {
      const found = await places.suggest(typed)
      expect(found.length).toBeGreaterThan(0)
      for (const p of found) expect(await places.locate(p.id)).toEqual(p)
    }
    expect(await places.locate('atlantis')).toBeNull()
  })
  it('an address or a digital address is no town', async () => {
    expect(await places.suggest('GA-183-8164')).toEqual([])
    expect(await places.suggest('12 Tema road')).toEqual([])
  })
  it('says nothing when nothing was asked, so the lists read no setting', () => {
    expect(asksNear({})).toBe(false)
    expect(asksNear({ near: 'accra' })).toBe(true)
    expect(asksNear({ within_minutes: 60 })).toBe(true)
  })
  it('names a spot by its nearest town, or not at all far from any', async () => {
    expect((await places.reverse(6.22, 0.09))?.name).toBe('Senchi')
    expect(await places.reverse(4.2, -4)).toBeNull()
  })
  it('roads: one answer for each, in order, from System → Planner\'s estimate; none across the sea', async () => {
    const [senchi, london, here] = await places.roads(ACCRA, [SENCHI, { lat: 51.5, lng: -0.12 }, ACCRA])
    expect(senchi).toEqual({ minutes: 108, km: 98 })
    expect(london).toBeNull()
    expect(here).toEqual({ minutes: 0, km: 0 })
    const [slower] = await builtinPlaces({ ...ROAD_DEFAULTS, roadKmh: 30 }).roads(ACCRA, [SENCHI])
    expect(slower!.minutes).toBeGreaterThan(senchi!.minutes)
  })
})

describe('near and within_minutes', () => {
  it('takes a town however it is written, and lat,lng to about a kilometre', async () => {
    for (const near of ['cape-coast', 'Cape Coast', ' cape coast, Ghana ', 'CAPE_COAST', 'Cape Coast Ghana', 'Cape Coast, Central Region', 'Cape Coast, Central, Ghana']) expect((await readNear({ near }, places))?.from.name).toBe('Cape Coast')
    expect((await readNear({ near: 'tema' }, places))?.from.name).toBe('Tema') // not Tema New Town
    expect((await readNear({ near: 'Téma' }, places))?.from.name).toBe('Tema')
    for (const near of ['kotoka', 'kotoka-airport', 'Kotoka International Airport']) expect((await readNear({ near }, places))?.from.name).toBe('Kotoka airport')
    expect((await readNear({ near: 'Sekondi-Takoradi' }, places))?.from.name).toBe('Takoradi')
    expect((await readNear({ near: 'mampong' }, places))?.from).toMatchObject({ name: 'Mampong', region: 'Ashanti' })
    expect(await readNear({ near: '5.60371, -0.18702', within_minutes: '90' }, places)).toMatchObject({ from: { lat: 5.6, lng: -0.19 }, within: 90 })
    expect((await readNear({ near: 'accra', within_minutes: 90 }, places))?.within).toBe(90)
    expect(await readNear({}, places)).toBeNull()
  })
  it('refuses what it can\'t place, and never says it back', async () => {
    expect(await refusal({ near: 'akim' })).toBe('400 near could be more than one place: Akim Oda (Eastern), Akim Swedru (Eastern). Send the whole name of one.')
    // Part of one name is another town's whole name: never guessed
    expect(await refusal({ near: 'nkwanta' })).toBe('400 near isn\'t a place we know by that name. Did you mean Duayaw Nkwanta (Ahafo)? Send its whole name.')
    for (const near of ['agona', 'new', 'town', 'sefwi']) expect(await refusal({ near }), near).toMatch(/^400 near (isn't|could be)/)
    expect(await refusal({ near: 'Mampong, Eastern' })).toMatch(/Did you mean Mampong \(Ashanti\)|could be more than one/)
    expect(await refusal({ near: 'a' })).toMatch(/for example Accra/)
    for (const near of ['14 Secret Close', 'Zanzibar', '', '   ', 'x'.repeat(81), ['accra', 'tema'], 7]) {
      const said = await refusal({ near })
      expect(said).toMatch(/^400 near (is|isn't) a/)
      expect(said).not.toMatch(/Secret|Zanzibar|xxx/)
    }
    expect(await refusal({ near: '51.5,-0.12' })).toMatch(/^400 near is outside the area/)
    expect(await refusal({ near: '999,0' })).toMatch(/^400 near is outside the area.*lat,lng in that order/)
    expect(await refusal({ within_minutes: 60 })).toMatch(/^400 within_minutes needs near/)
    for (const within_minutes of ['0', '4', '721', '1h', '', '-30', 30.5, null]) expect(await refusal({ near: 'accra', within_minutes }), String(within_minutes)).toMatch(/^400 within_minutes is a whole number/)
  })
})

describe('nearest first by road', () => {
  /** Roads of so many minutes, by latitude, whatever the provider */
  const roads = (of: Record<number, { minutes: number, km: number } | null>) => ({ roads: async (_: unknown, to: Array<{ lat: number }>) => to.map(t => of[t.lat] ?? null) }) as unknown as PlaceService
  const items = [{ slug: 'nowhere' }, { slug: 'far', lat: 3, lng: 0 }, { slug: 'an-hour', lat: 2, lng: 0 }, { slug: 'no-road', lat: 4, lng: 0 }, { slug: 'here', lat: 1, lng: 0 }, { slug: 'an-hour-closer', lat: 5, lng: 0 }]
  const service = roads({ 1: { minutes: 0, km: 0 }, 2: { minutes: 62, km: 60 }, 3: { minutes: 170, km: 160 }, 4: null, 5: { minutes: 64, km: 55 } })
  it('what has no place or no road comes last, in its own order', async () => {
    const got = await byRoad(items, { lat: 1, lng: 0 }, null, service)
    expect(got.map(x => x.item.slug)).toEqual(['here', 'an-hour-closer', 'an-hour', 'far', 'nowhere', 'no-road'])
    expect(got.map(x => x.travel?.minutes ?? null)).toEqual([0, 60, 60, 170, null, null])
  })
  it('the limit is held against the minutes shown, and leaves out what can\'t be placed', async () => {
    const within = async (m: number) => (await byRoad(items, { lat: 1, lng: 0 }, m, service)).map(x => x.item.slug)
    expect(await within(60)).toEqual(['here', 'an-hour-closer', 'an-hour']) // "about 1 h" is within 60
    expect(await within(55)).toEqual(['here'])
  })
})

describe('the answer', () => {
  it('calls the place near, and leaves from free for where a guest starts (D469)', () => {
    const spec = openApiSpec('', { name: '' })
    for (const path of ['/stays', '/experiences'] as const) {
      const keys = Object.keys((spec.paths[path].get.responses[200] as { content: { 'application/json': { schema: { properties: object } } } }).content['application/json'].schema.properties)
      expect(keys).toContain('near')
      expect(keys).not.toContain('from')
    }
    expect(v1Near({ name: 'Accra', region: 'Greater Accra', lat: 5.6, lng: -0.19, typed: '14 Secret Close' } as never)).toEqual({ name: 'Accra', region: 'Greater Accra', lat: 5.6, lng: -0.19 })
  })
})
