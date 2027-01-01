import { beforeEach, describe, expect, it, vi } from 'vitest'
import { travelMinutes } from '../../../layers/catalogue/shared/utils/nearYou'
import answers from './place-answers.json'

/**
 * The one door (#1270, D467) with each company behind it: what is kept, who is
 * asked, and what answers when they can't. The cache, the settings and the
 * network are stood in for; the terms and the adapters are the real ones.
 */
const state = vi.hoisted(() => ({
  provider: 'builtin', limits: { lookups: 10_000, address: 500 } as Record<string, number>, used: 0,
  kept: [] as Array<{ provider: string, kind: string, answer: unknown, days: number | null }>, roads: [] as Array<{ provider: string, days: number | null, size: number }>, told: [] as unknown[]
}))
vi.mock('~~/server/utils/ruleSettings', () => ({ rulesNow: async (g: { key: string, defaults: unknown }) => g.key === 'places' ? { provider: state.provider } : g.defaults }))
vi.mock('../../../layers/rules/server/utils/rulebook', () => ({ ruleLimits: async () => state.limits }))
vi.mock('../../../layers/activity/server/utils/trace', () => ({ trace: async (e: unknown) => { state.told.push(e) } }))
vi.mock('../../../layers/catalogue/server/utils/placeCache', () => ({
  keptAnswer: async () => null,
  keptRoads: async () => new Map(),
  keepAnswer: async (provider: string, kind: string, _key: string, answer: unknown, days: number | null) => { if (days !== 0) state.kept.push({ provider, kind, answer, days }) },
  keepRoads: async (provider: string, _from: string, roads: Map<string, unknown>, days: number | null) => { if (days !== 0 && roads.size) state.roads.push({ provider, days, size: roads.size }) },
  takeLookups: async (_p: string, _k: string, n: number, most: number) => state.used + n > most ? false : !!(state.used += n)
}))
const { forgetPlaceTroubles, placeService } = await import('../../../layers/catalogue/server/utils/placeService')

const accra = { lat: 5.6037, lng: -0.187 }
const senchi = { lat: 6.21, lng: 0.08 }
const ada = { lat: 5.783, lng: 0.633 }
const asked: string[] = []
/** Answers by what is in the address; anything else is a server in trouble */
const network = (by: Record<string, unknown>) => vi.stubGlobal('fetch', async (url: string) => {
  asked.push(url)
  const hit = Object.entries(by).find(([part]) => url.includes(part))
  return hit ? { ok: true, status: 200, json: async () => hit[1] } : { ok: false, status: 503, json: async () => ({}) }
})
let guests = 0
const guest = (told: 'osm' | 'geoapify' | 'mapbox' | 'google' | null) => ({ told, address: `10.0.0.${++guests}` })

beforeEach(() => {
  Object.assign(state, { provider: 'builtin', limits: { lookups: 10_000, address: 500 }, used: 0, kept: [], roads: [], told: [] })
  asked.length = 0
  forgetPlaceTroubles()
  vi.stubGlobal('useRuntimeConfig', () => ({ betterAuthSecret: 'unit-test-only', places: { googleKey: 'g', mapboxToken: 'm', osmSearchUrl: 'http://photon.internal', osmRoadsUrl: 'http://osrm.internal' } }))
})

describe('an id that holds its place', () => {
  it('is read only when this server gave it', async () => {
    state.provider = 'osm'
    network({ 'photon.internal': answers.photon })
    const s = await placeService(guest('osm'))
    const { answer: [first] } = await s.suggest('labadi')
    expect((await s.locate(first!.id)).answer).toMatchObject({ name: 'Labadi Beach', town: 'Accra' })
    // Kumasi by name with the coast's point, as somebody could write it: priced as a short trip and driven as a long one (#1121)
    const forged = Buffer.from(JSON.stringify(['Kumasi', 5.56, -0.14, 'Kumasi', 'Ashanti', 'Ghana'])).toString('base64url')
    for (const id of [`osm:${forged}`, `osm:${first!.id.slice(4, 26)}${forged}`, 'osm:', 'osm:x']) expect((await s.locate(id)).answer).toBeNull()
  })
})

describe('what is kept', () => {
  it('Google: the point of a place, for 29 days, and nothing else', async () => {
    state.provider = 'google'
    network({ ':autocomplete': answers.googleAutocomplete, '/v1/places/': answers.googleDetails, 'computeRouteMatrix': answers.googleMatrix })
    const s = await placeService(guest('google'))
    const { answer: [first] } = await s.suggest('kempinski', accra, 'session-1234')
    expect((await s.locate(first!.id, 'session-1234')).answer).toMatchObject({ town: 'Accra', lat: 5.5566 })
    expect((await s.roads(accra, [senchi, ada])).by).toBe('google')
    expect(state.kept).toEqual([{ provider: 'google', kind: 'locate', answer: { lat: 5.5566, lng: -0.1969 }, days: 29 }])
    expect(state.roads).toEqual([])
    // One for the words, one for the place, one for each road
    expect(state.used).toBe(4)
  })
  it('Mapbox: nothing at all', async () => {
    state.provider = 'mapbox'
    network({ '/geocode/': answers.mapboxForward, '/directions-matrix/': answers.mapboxMatrix })
    const s = await placeService(guest('mapbox'))
    await s.suggest('oxford street')
    await s.roads(accra, [senchi, ada])
    expect([state.kept, state.roads, state.used]).toEqual([[], [], 3])
  })
  it('OpenStreetMap: both, with no end, and our own server isn\'t counted', async () => {
    state.provider = 'osm'
    network({ 'photon.internal': answers.photon, 'osrm.internal': answers.osrm })
    const s = await placeService(guest('osm'))
    await s.suggest('labadi')
    await s.roads(accra, [senchi, ada])
    expect(state.kept).toMatchObject([{ provider: 'osm', kind: 'suggest', days: null }])
    expect(state.roads).toEqual([{ provider: 'osm', days: null, size: 1 }])
    expect(state.used).toBe(0)
  })
})

describe('who is asked', () => {
  it('only the company the guest\'s page named, so a switch never surprises them', async () => {
    state.provider = 'google'
    network({ ':autocomplete': answers.googleAutocomplete })
    for (const told of ['osm', 'mapbox', null] as const) expect((await (await placeService(guest(told))).suggest('kempinski')).by).toBe('builtin')
    expect(asked).toEqual([])
    // The business's own question has no guest to tell
    expect((await (await placeService()).suggest('kempinski')).by).toBe('google')
  })
  it('nobody, for an id that can\'t be one: it isn\'t counted either', async () => {
    state.provider = 'google'
    network({})
    expect((await (await placeService(guest('google'))).locate('google:x')).answer).toBeNull()
    expect([asked.length, state.used]).toEqual([0, 0])
  })
  it('nobody past the month\'s limit, or one address\'s share of a day', async () => {
    state.provider = 'google'
    network({ ':autocomplete': answers.googleAutocomplete })
    state.limits = { lookups: 1, address: 500 }
    expect((await (await placeService(guest('google'))).suggest('a b c')).by).toBe('google')
    expect((await (await placeService(guest('google'))).suggest('a b c')).by).toBe('builtin')
    state.limits = { lookups: 10_000, address: 2 }
    const one = guest('google')
    const by = []
    for (let i = 0; i < 3; i++) by.push((await (await placeService(one)).suggest('a b c')).by)
    expect(by).toEqual(['google', 'google', 'builtin'])
    expect((await (await placeService(guest('google'))).suggest('a b c')).by).toBe('google')
  })
})

describe('when a company can\'t', () => {
  it('our own list answers at once, it is left alone a while, and the event has a code alone', async () => {
    state.provider = 'google'
    network({})
    const s = await placeService(guest('google'))
    expect(await s.suggest('ada foah')).toMatchObject({ by: 'builtin', answer: [{ name: 'Ada Foah' }] })
    expect((await s.roads(accra, [senchi])).answer[0]!.minutes).toBe(travelMinutes(accra, senchi))
    expect(asked).toHaveLength(1)
    expect(state.told).toEqual([expect.objectContaining({ action: 'places.fell_back', facts: { tool: 'google', reason: 'failed' } })])
  })
  it('a road it has none for keeps our estimate, beside the ones it knows', async () => {
    state.provider = 'osm'
    network({ 'osrm.internal': answers.osrm })
    const { by, answer } = await (await placeService(guest('osm'))).roads(accra, [senchi, ada])
    expect([by, answer.map(r => r.minutes)]).toEqual(['osm', [88, travelMinutes(accra, ada)]])
  })
})
