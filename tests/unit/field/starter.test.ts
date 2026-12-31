import { afterEach, describe, expect, it, vi } from 'vitest'
import { asProven, fromTown, searchTowns } from '../../../layers/catalogue/app/lib/ghanaTowns'
import { STARTER_RULES, shownUses } from '../../../layers/field/shared/utils/starterRules'
import { checkPlace, doubles, nearestFirst, PLACE_USES, samePlace, STARTER_KINDS, starterFrom } from '../../../layers/field/shared/utils/starter'
import { SCOUT_ICONS, useIcon } from '../../../layers/field/app/utils/scoutIcons'
import type { PlaceUse } from '../../../layers/field/shared/utils/starter'

vi.stubGlobal('createError', (e: object) => Object.assign(new Error('refused'), e))
const { readPage, shortList, starterBase, StarterStopped } = await import('../../../layers/field/server/utils/starterImport')

/** Starter places (#1306, D482). The record is in the shape of PlacesGH's own published schema (apps/api/src/modules/places/schemas.ts) */
const theirs = {
  id: 'gh_pl_ne83r7z9s2kq', name: '  Boti   Waterfalls ', display_name: 'Boti Waterfalls', alt_names: [], category: 'tourism.attraction', location: { lat: 6.1929081, lng: -0.2164016 },
  area: { region: { id: 'GH-EP', name: 'Eastern' }, district: { id: 'gh_ds_x', name: 'Yilo-Krobo Municipal District', type: 'municipal' }, locality: { id: 'gh_lc_x', name: 'Boti', type: 'village' }, neighbourhood: null },
  address: 'Boti, Eastern', attributes: { phone: ['+233244000000'] }, image: null, status: 'active', verification: 'unverified', confidence: 0.55
}
const town = { id: 'gh_lc_01e4mey6z1n1', name: 'Satawa', type: 'village', location: { lat: 6.289529, lng: -0.2596647 }, population: null, region: { id: 'GH-EP', name: 'Eastern' }, district: { name: 'Yilo-Krobo Municipal District' }, parent: null }

describe('what is taken from the open data', () => {
  it('a name, what it is, a pin, a town and a region, and nothing else', () => {
    expect(starterFrom('place', theirs)).toEqual({ id: theirs.id, use: 'see', what: 'Sight', name: 'Boti Waterfalls', lat: 6.1929081, lng: -0.2164016, town: 'Boti', region: 'Eastern' })
    expect(starterFrom('town', town)).toEqual({ id: town.id, use: 'town', what: 'Village', name: 'Satawa', lat: 6.289529, lng: -0.2596647, town: 'Yilo-Krobo Municipal District', region: 'Eastern' })
  })
  it.each([
    ['closed', { ...theirs, status: 'closed' }], ['a kind we have no use for', { ...theirs, category: 'religion.church' }], ['a kind that is a word every object has', { ...theirs, category: 'constructor' }], ['outside Ghana', { ...theirs, location: { lat: 51.5, lng: -0.1 } }],
    ['a pin that is words', { ...theirs, location: { lat: '6.1', lng: '-0.2' } }], ['no name', { ...theirs, name: '' }], ['another kind of id', { ...theirs, id: '../../etc' }], ['nothing', null], ['words', 'Boti']
  ])('nothing from one that is %s', (_what, v) => expect(starterFrom('place', v)).toBeNull())
  it('no hamlet', () => expect(starterFrom('town', { ...town, type: 'hamlet' })).toBeNull())
  it('every kind has a use we know, and every use a drawing', () => {
    for (const k of Object.values(STARTER_KINDS)) expect(Object.keys(PLACE_USES)).toContain(k.use)
    for (const u of Object.keys(PLACE_USES) as PlaceUse[]) expect(SCOUT_ICONS[useIcon(u)]).toBeTruthy()
  })
})

describe('two of one', () => {
  const at = (id: string, name: string, metres: number, use = 'see') => ({ id, name, use, lat: 6 + metres / 111_195, lng: 0 })
  it('the same name and use close by is one, however it is written; the first stays', () => {
    expect(doubles([at('a', 'Huhunya Waterfalls', 0), at('b', 'HUHUNYA  waterfalls', 30), at('c', 'Huhunya Waterfalls', 5000), at('d', 'Huhunya Waterfalls', 30, 'town'), at('e', 'Akaa Falls', 10)], 300)).toEqual(['b'])
    expect(samePlace(at('a', 'Café Zé', 0), at('b', 'cafe ze', 299), 300)).toBe(true)
  })
})

describe('what a scout says of one', () => {
  it('is kept as they wrote it, or they are told what is missing', () => {
    expect(checkPlace({ name: ' Boti  Falls ', use: 'see', lat: 6.19, lng: -0.21 })).toEqual({ fields: { name: 'Boti Falls', use: 'see', lat: 6.19, lng: -0.21 } })
    expect(checkPlace({ name: 'B', use: 'see', lat: 6, lng: 0 })).toHaveProperty('problem')
    expect(checkPlace({ name: 'Boti', use: 'toString', lat: 6, lng: 0 })).toEqual({ problem: 'Choose what it is.' })
    expect(checkPlace({ name: 'Boti', use: 'see', lat: Number.NaN, lng: 0 })).toEqual({ problem: 'Set the pin, standing there.' })
  })
  it('the nearest first, once the phone knows where it is', () => {
    const list = [{ lat: 6.2, lng: 0 }, { lat: 6.01, lng: 0 }]
    expect(nearestFirst(list, null).map(x => x.lat)).toEqual([6.2, 6.01])
    expect(nearestFirst(list, { lat: 6, lng: 0 }).map(x => x.lat)).toEqual([6.01, 6.2])
  })
  it('every use is shown to scouts until it is switched off', () => {
    expect(shownUses(STARTER_RULES.defaults)).toEqual(Object.keys(PLACE_USES))
    expect(shownUses({ ...STARTER_RULES.defaults, show_road: 'no' })).not.toContain('road')
  })
})

describe('a list that came back short', () => {
  const held = new Map([['Fort', 1], ['Fuel station', 4], ['Pharmacy', 30], ['Town', 30]])
  const short = (...missing: Array<[string, number]>) => shortList(new Map(missing), held)
  it('is one without more than half of what we hold, and no other', () => {
    expect(short(['Pharmacy', 16])).toEqual({ list: 'Pharmacy', missing: 16, had: 30 })
    expect(short(['Pharmacy', 15], ['Fuel station', 2])).toBeUndefined()
  })
  it('is the same one however the rows come: the one missing most, then by name (#1345)', () => {
    for (const [a, b] of [[['Fort', 1], ['Pharmacy', 30]], [['Town', 30], ['Pharmacy', 30]]] as Array<Array<[string, number]>>) {
      expect(short(a!, b!)?.list).toBe('Pharmacy')
      expect(short(b!, a!)?.list).toBe('Pharmacy')
    }
  })
})

describe('reading a page', () => {
  afterEach(() => vi.unstubAllEnvs())
  const answers = (...list: Array<Response | null>) => { const asked: string[] = []; return { asked, get: async (u: string) => { asked.push(u); const r = list.shift(); if (!r) throw new Error('no answer'); return r } } }
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
  it('waits as long as it is told, then goes on', async () => {
    vi.stubEnv('NUXT_PUBLIC_BRAND_NAME', 'Test')
    const waited: number[] = []
    const a = answers(new Response('', { status: 429, headers: { 'retry-after': '7' } }), null, ok({ data: [1], next_cursor: 'abc' }))
    expect(await readPage('/v1/places?x', a.get, async (ms) => { waited.push(ms) })).toEqual({ data: [1], next: 'abc' })
    expect(waited).toEqual([7000, 4000])
    expect(a.asked.every(u => u === 'https://api.placesgh.dev/v1/places?x')).toBe(true)
  })
  it('stops, in our words, when nobody answers or it isn\'t what we expected', async () => {
    vi.stubEnv('NUXT_PUBLIC_BRAND_NAME', 'Test')
    await expect(readPage('/x', answers(null, null, null, null).get, async () => {})).rejects.toThrow('They didn\'t answer.')
    await expect(readPage('/x', answers(ok({ places: [] })).get, async () => {})).rejects.toBeInstanceOf(StarterStopped)
    // JSON in another shape: asking again won't change it. No `next_cursor` could be a list cut short that looks whole
    for (const body of [{ places: [] }, null, [], { data: [1] }, { data: [1], next_cursor: '' }]) {
      const a = answers(ok(body), ok({ data: [], next_cursor: null }))
      await expect(readPage('/x', a.get, async () => {}), JSON.stringify(body)).rejects.toThrow('wasn\'t what we expected')
      expect(a.asked).toHaveLength(1)
    }
  })
  it('asks again for an answer that is cut off on the way, or isn\'t JSON, as for no answer', async () => {
    vi.stubEnv('NUXT_PUBLIC_BRAND_NAME', 'Test')
    const whole = JSON.stringify({ data: [1, 2], next_cursor: null })
    const cut = () => new Response(whole.slice(0, 12), { status: 200 })
    const broken = () => ({ ok: true, status: 200, text: async () => { throw new Error('reset') } }) as unknown as Response
    const waited: number[] = []
    const a = answers(cut(), new Response('<html>Bad gateway', { status: 200 }), broken(), ok({ data: [1, 2], next_cursor: null }))
    expect(await readPage('/x', a.get, async (ms) => { waited.push(ms) })).toEqual({ data: [1, 2], next: null })
    expect(waited).toEqual([2000, 4000, 6000])
    await expect(readPage('/x', answers(cut(), cut(), cut(), cut()).get, async () => {})).rejects.toThrow('They didn\'t answer.')
  })
  it('a stand-in only on localhost, and never in production', () => {
    expect(starterBase({ NUXT_STARTER_TEST_BASE: 'http://localhost:4021' }).base).toBe('http://localhost:4021')
    expect(starterBase({ NUXT_STARTER_TEST_BASE: 'http://localhost:4021', NUXT_SITE_ENV: 'production' }).base).toBe('https://api.placesgh.dev')
    expect(starterBase({ NUXT_STARTER_TEST_BASE: 'https://example.com' }).base).toBe('https://api.placesgh.dev')
  })
})

describe('a guest typing where they start (D483)', () => {
  it('finds a place we proved, after our own towns, and starts at it', () => {
    const proven = asProven([{ name: 'Kpong Falls', region: 'Eastern', lat: 6.1, lng: 0.05, use: 'see' }, { name: 'Kpong', region: 'Eastern', lat: 6.3, lng: 0.2, use: 'town' }, { name: 'Satawa', region: 'Eastern', lat: 6.28, lng: -0.25, use: 'town' }])
    expect(searchTowns('kpong', 6, null, proven).map(t => [t.name, t.lat])).toEqual([['Kpong', 6.16], ['Kpong Falls', 6.1]])
    expect(fromTown(searchTowns('kpong falls', 1, null, proven)[0]!)).toEqual({ slug: null, name: 'Kpong Falls', lat: 6.1, lng: 0.05, spot: true })
    expect(fromTown(searchTowns('satawa', 1, null, proven)[0]!)).toEqual({ slug: null, name: 'Satawa', lat: 6.28, lng: -0.25 })
  })
  it('without the list, towns alone are found', () => expect(searchTowns('satawa', 6)).toEqual([]))
})
