/** `near` and `within_minutes` on the public API and the MCP tools (#1270, D469) */
import { describe, expect, it } from 'vitest'
import { openApiSpec, v1Near } from '../../../layers/catalogue/shared/utils/apiV1'
import { asksNear, byRoad, readNear } from '../../../layers/catalogue/server/utils/nearQuery'
import { START_PLACES } from '../../../layers/catalogue/shared/utils/nearYou'
import { TOWNS } from '../../../layers/catalogue/app/lib/ghanaTowns'
import { ROAD_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'

const near1 = (q: object) => readNear(q, ROAD_DEFAULTS)
const refusal = (q: object) => {
  try { near1(q) }
  catch (e) { return `${(e as { statusCode: number }).statusCode} ${(e as { statusMessage: string }).statusMessage}` }
  return 'no refusal'
}

describe('near and within_minutes', () => {
  it('every town on our list, and every starting place, is found by its whole name or its address', () => {
    for (const town of [...TOWNS, ...START_PLACES]) {
      const t = START_PLACES.find(p => p.name === town.name) ?? town
      for (const near of [t.name, t.name.toLowerCase().replace(/[^a-z]+/g, '-')]) expect(near1({ near })?.from, near).toMatchObject({ name: t.name, lat: t.lat, lng: t.lng })
    }
  })
  it('says nothing when nothing was asked, so the lists read no setting', () => {
    expect(asksNear({})).toBe(false)
    expect(asksNear({ near: 'accra' })).toBe(true)
    expect(asksNear({ within_minutes: 60 })).toBe(true)
  })
  it('knows a spot from a town that was named, so its road is never asked of a map company (D382, D467)', () => {
    expect(near1({ near: '6.22,0.09' })?.from).toMatchObject({ name: 'Senchi', spot: true })
    expect(near1({ near: 'senchi' })?.from.spot).toBeUndefined()
  })
  it('takes a town however it is written, and lat,lng to about a kilometre', async () => {
    for (const near of ['cape-coast', 'Cape Coast', ' cape coast, Ghana ', 'CAPE_COAST', 'Cape Coast Ghana', 'Cape Coast, Central Region', 'Cape Coast, Central, Ghana']) expect((near1({ near }))?.from.name).toBe('Cape Coast')
    expect((near1({ near: 'tema' }))?.from.name).toBe('Tema') // not Tema New Town
    expect((near1({ near: 'Téma' }))?.from.name).toBe('Tema')
    for (const near of ['kotoka', 'kotoka-airport', 'Kotoka International Airport']) expect((near1({ near }))?.from.name).toBe('Kotoka airport')
    expect((near1({ near: 'Sekondi-Takoradi' }))?.from.name).toBe('Takoradi')
    expect((near1({ near: 'mampong' }))?.from).toMatchObject({ name: 'Mampong', region: 'Ashanti' })
    expect(near1({ near: '5.60371, -0.18702', within_minutes: '90' })).toMatchObject({ from: { lat: 5.6, lng: -0.19 }, within: 90 })
    expect((near1({ near: 'accra', within_minutes: 90 }))?.within).toBe(90)
    expect(near1({})).toBeNull()
  })
  it('refuses what it can\'t place, and never says it back', async () => {
    expect(refusal({ near: 'akim' })).toBe('400 near could be more than one place: Akim Oda (Eastern), Akim Swedru (Eastern). Send the whole name of one.')
    // Part of one name is another town's whole name: never guessed
    expect(refusal({ near: 'nkwanta' })).toBe('400 near isn\'t a place we know by that name. Did you mean Duayaw Nkwanta (Ahafo)? Send its whole name.')
    for (const near of ['agona', 'new', 'town', 'sefwi']) expect(refusal({ near }), near).toMatch(/^400 near (isn't|could be)/)
    expect(refusal({ near: 'Mampong, Eastern' })).toMatch(/Did you mean Mampong \(Ashanti\)|could be more than one/)
    expect(refusal({ near: 'a' })).toMatch(/for example Accra/)
    for (const near of ['14 Secret Close', 'Zanzibar', '', '   ', 'x'.repeat(81), ['accra', 'tema'], 7]) {
      const said = refusal({ near })
      expect(said).toMatch(/^400 near (is|isn't) a/)
      expect(said).not.toMatch(/Secret|Zanzibar|xxx/)
    }
    expect(refusal({ near: '51.5,-0.12' })).toMatch(/^400 near is outside the area/)
    expect(refusal({ near: '999,0' })).toMatch(/^400 near is outside the area.*lat,lng in that order/)
    expect(refusal({ within_minutes: 60 })).toMatch(/^400 within_minutes needs near/)
    for (const within_minutes of ['0', '4', '721', '1h', '', '-30', 30.5, null]) expect(refusal({ near: 'accra', within_minutes }), String(within_minutes)).toMatch(/^400 within_minutes is a whole number/)
  })
})

describe('nearest first by road', () => {
  /** Roads of so many minutes, by latitude, whatever the provider */
  const roads = (of: Record<number, { minutes: number, km: number } | null>) => async (to: Array<{ lat: number }>) => to.map(t => of[t.lat] ?? null)
  const items = [{ slug: 'nowhere' }, { slug: 'far', lat: 3, lng: 0 }, { slug: 'an-hour', lat: 2, lng: 0 }, { slug: 'no-road', lat: 4, lng: 0 }, { slug: 'here', lat: 1, lng: 0 }, { slug: 'an-hour-closer', lat: 5, lng: 0 }]
  const service = roads({ 1: { minutes: 0, km: 0 }, 2: { minutes: 62, km: 60.4 }, 3: { minutes: 170, km: 160 }, 4: null, 5: { minutes: 64, km: 55 } })
  it('what has no place or no road comes last, in its own order', async () => {
    const got = await byRoad(items, null, service)
    expect(got.map(x => x.item.slug)).toEqual(['here', 'an-hour-closer', 'an-hour', 'far', 'nowhere', 'no-road'])
    expect(got[2]!.travel).toEqual({ minutes: 60, km: 60 })
    expect(got.map(x => x.travel?.minutes ?? null)).toEqual([0, 60, 60, 170, null, null])
  })
  it('the limit is held against the minutes shown, and leaves out what can\'t be placed', async () => {
    const within = async (m: number) => (await byRoad(items, m, service)).map(x => x.item.slug)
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
