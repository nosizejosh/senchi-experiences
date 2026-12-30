import { describe, expect, it } from 'vitest'
import { nearestTown, searchTowns } from '../../../layers/catalogue/app/lib/ghanaTowns'
import { byTravel, chosenStart, keptPlace, roadStart, START_PLACES, startWords, straightKm, travelMinutes } from '../../../layers/catalogue/shared/utils/nearYou'
import { ROAD_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'
import { ghanaPostCode, nearlySame, PLACE_PROVIDERS, PLACE_TERMS, roughly, tidyTyped } from '../../../layers/catalogue/shared/utils/places'
import { PLACE_RULES } from '../../../layers/catalogue/shared/utils/placeRules'
import { idWithPlace, placeInId } from '../../../layers/catalogue/server/places/ask'
import { builtinPlaces } from '../../../layers/catalogue/server/places/builtin'
import { googlePlaces } from '../../../layers/catalogue/server/places/google'
import { mapboxPlaces } from '../../../layers/catalogue/server/places/mapbox'
import { osmPlaces } from '../../../layers/catalogue/server/places/osm'
import { PlaceProblem, type PlaceFetch } from '../../../layers/catalogue/server/places/types'
import { placeCompany, placesNowOf } from '../../../layers/catalogue/server/utils/placeEnv'
import answers from './place-answers.json'

/**
 * The place service's adapters (#1270, D467), with no network. The answers in
 * place-answers.json are in each company's documented shape (the address is
 * beside each), written for Ghana by hand: Google's and Mapbox's terms don't
 * let real ones be kept in a repository. scripts/place-providers.mjs is what
 * asks the companies themselves.
 */
const KEY = 'a-key-that-must-not-show'
const accra = { lat: 5.6037, lng: -0.187 }
const senchi = { lat: 6.21, lng: 0.08 }
const ada = { lat: 5.783, lng: 0.633 }

/** Answers one question, and remembers how it was asked */
function saying(answer: unknown, status = 200) {
  const asked: Array<{ url: URL, method: string, headers: Record<string, string>, body: Record<string, unknown> | null }> = []
  const fetcher: PlaceFetch = async (url, init) => {
    asked.push({ url: new URL(url), method: init?.method ?? 'GET', headers: init?.headers ?? {}, body: init?.body ? JSON.parse(init.body) : null })
    return { ok: status < 400, status, json: async () => answer }
  }
  return { asked, fetcher }
}

describe('our own list (builtin) is today\'s Near you, to the minute', () => {
  const own = builtinPlaces(ROAD_DEFAULTS)
  it('finds what the sheet finds, in its order', async () => {
    for (const typed of ['ad', 'Tem', 'kotoka', 'east legon', 'zzz', '']) {
      expect((await own.suggest(typed, { near: accra })).map(s => s.name), typed).toEqual(searchTowns(typed, 5, accra).map(t => t.name))
    }
    expect((await own.suggest('kotoka', {}))[0]).toMatchObject({ name: 'Kotoka airport', kind: 'airport', area: 'Greater Accra' })
  })
  it('gives each town back by its id', async () => {
    for (const typed of ['Senchi', 'Tema New Town', 'Kotoka airport']) {
      const [s] = await own.suggest(typed, {})
      expect(await own.locate(s!.id)).toMatchObject({ name: typed, country: 'GH' })
    }
    expect(await own.locate('atlantis')).toBeNull()
  })
  it('works out every road as travelMinutes() does', async () => {
    const to = [senchi, ada, accra, ...START_PLACES]
    expect((await own.roads(accra, to)).map(r => r!.minutes)).toEqual(to.map(p => travelMinutes(accra, p)))
    expect((await own.roads(accra, [senchi]))[0]!.km).toBeCloseTo(straightKm(accra, senchi) * 1.3, 0)
  })
  it('names a spot by the nearest town, or not at all', async () => {
    expect((await own.reverse(5.67, -0.02))!.name).toBe(nearestTown({ lat: 5.67, lng: -0.02 }, 25)!.town.name)
    expect(await own.reverse(0, -20)).toBeNull()
  })
})

describe('Mapbox', () => {
  it('asks in Ghana, near the start, and reads towns and streets', async () => {
    const s = saying(answers.mapboxForward)
    const got = await mapboxPlaces({ token: KEY, fetcher: s.fetcher }).suggest('oxford; street', { near: accra })
    expect(got.map(({ id: _, ...p }) => p)).toEqual([
      { name: 'Oxford Street', area: 'Osu, Accra', kind: 'address' }, { name: 'Oxford', area: 'Kumasi, Ashanti', kind: 'town' }
    ])
    expect(s.asked[0]!.url.pathname).toBe('/search/geocode/v6/forward')
    expect(Object.fromEntries(s.asked[0]!.url.searchParams)).toMatchObject({ q: 'oxford street', country: 'gh', proximity: '-0.187,5.6037', access_token: KEY })
    // Not asked to be kept: `permanent` is another price and another promise
    expect(s.asked[0]!.url.searchParams.has('permanent')).toBe(false)
  })
  it('has the point in the id, so choosing one asks nobody', async () => {
    const s = saying(answers.mapboxForward)
    const a = mapboxPlaces({ token: KEY, fetcher: s.fetcher })
    const [first] = await a.suggest('oxford', {})
    expect(await a.locate(first!.id)).toEqual({ id: first!.id, name: 'Oxford Street', lat: 5.5571, lng: -0.1824, town: 'Accra', region: 'Greater Accra', country: 'GH' })
    expect(s.asked).toHaveLength(1)
  })
  it('asks for many roads at once, and says when there is none', async () => {
    const s = saying(answers.mapboxMatrix)
    expect(await mapboxPlaces({ token: KEY, fetcher: s.fetcher }).roads(accra, [senchi, ada, { lat: 0, lng: 0 }])).toEqual([{ minutes: 91, km: 86.4 }, { minutes: 112, km: 104 }, null])
    expect(s.asked[0]!.url.pathname).toBe('/directions-matrix/v1/mapbox/driving/-0.187,5.6037;0.08,6.21;0.633,5.783;0,0')
    expect(Object.fromEntries(s.asked[0]!.url.searchParams)).toMatchObject({ sources: '0', destinations: '1;2;3', annotations: 'duration,distance' })
  })
})

describe('Google', () => {
  it('asks with the session, and the key in a header, never the address', async () => {
    const s = saying(answers.googleAutocomplete)
    const got = await googlePlaces({ key: KEY, fetcher: s.fetcher }).suggest('kempinski', { near: accra, session: 'session-1234' })
    expect(got).toEqual([
      { id: 'ChIJexampleKempinski01', name: 'Kempinski Hotel Gold Coast City', area: 'Gamel Abdul Nasser Avenue, Accra', kind: 'hotel' },
      { id: 'ChIJexampleKotoka0001', name: 'Kotoka International Airport', area: 'Accra', kind: 'airport' }
    ])
    expect(s.asked[0]!.url.href).toBe('https://places.googleapis.com/v1/places:autocomplete')
    expect(s.asked[0]!.headers['x-goog-api-key']).toBe(KEY)
    expect(s.asked[0]!.body).toMatchObject({ input: 'kempinski', includedRegionCodes: ['gh'], sessionToken: 'session-1234' })
  })
  it('ends the session at the Essentials price: no name is asked for', async () => {
    const s = saying(answers.googleDetails)
    const a = googlePlaces({ key: KEY, fetcher: s.fetcher })
    expect(await a.locate('ChIJexampleKempinski01', { session: 'session-1234' })).toEqual({ id: 'ChIJexampleKempinski01', name: null, lat: 5.5566, lng: -0.1969, town: 'Accra', region: 'Greater Accra', country: 'GH' })
    expect(s.asked[0]!.headers['x-goog-fieldmask']).toBe('location,addressComponents')
    expect(s.asked[0]!.url.searchParams.get('sessionToken')).toBe('session-1234')
    expect([a.isId('ChIJexampleKempinski01'), a.isId('../places?x'), a.isId('x')]).toEqual([true, false, false])
    expect(await a.locate('../places?x', {})).toBeNull()
    expect(s.asked).toHaveLength(1)
  })
  it('puts the roads back in order, whatever order they come in', async () => {
    const s = saying(answers.googleMatrix)
    expect(await googlePlaces({ key: KEY, fetcher: s.fetcher }).roads(accra, [senchi, ada, { lat: 0, lng: 0 }])).toEqual([{ minutes: 98, km: 85.9 }, { minutes: 121, km: 104.8 }, null])
    // Any other preference is the Pro price
    expect(s.asked[0]!.body).toMatchObject({ travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE' })
  })
})

describe('Google\'s reverse', () => {
  it('takes a refusal sent with a 200 for a refusal, and nothing there for nothing', async () => {
    const at = (answer: unknown) => googlePlaces({ key: KEY, fetcher: saying(answer).fetcher }).reverse(5.6, -0.2)
    await expect(at({ status: 'REQUEST_DENIED', results: [] })).rejects.toMatchObject({ code: 'failed', status: 403 })
    expect(await at({ status: 'ZERO_RESULTS', results: [] })).toBeNull()
  })
})

describe('OpenStreetMap', () => {
  const ours = { search: 'http://photon.internal', roads: 'http://osrm.internal' }
  it('Photon: Ghana alone, each place once, landmarks and hotels too', async () => {
    const s = saying(answers.photon)
    const got = await osmPlaces(ours, s.fetcher).suggest('labadi', { near: accra })
    expect(got.map(({ id: _, ...p }) => p)).toEqual([
      { name: 'Labadi Beach', area: 'Accra, Greater Accra', kind: 'landmark' }, { name: 'Labadi Beach Hotel', area: 'Accra, Greater Accra', kind: 'hotel' }, { name: 'La', area: 'Accra, Greater Accra', kind: 'town' }
    ])
    expect(s.asked[0]!.url.host).toBe('photon.internal')
  })
  it('OSRM: many roads at once', async () => {
    const s = saying(answers.osrm)
    expect(await osmPlaces(ours, s.fetcher).roads(accra, [senchi, ada])).toEqual([{ minutes: 88, km: 86.1 }, null])
    expect(s.asked[0]!.url.pathname).toBe('/table/v1/driving/-0.187,5.6037;0.08,6.21;0.633,5.783')
  })
  it('Geoapify answers in the same words', async () => {
    const s = saying(answers.geoapify)
    const a = osmPlaces({ geoapifyKey: KEY }, s.fetcher)
    const [first] = await a.suggest('accra mall', {})
    expect(first).toMatchObject({ name: 'Accra Mall', area: 'Accra, Greater Accra', kind: 'landmark' })
    expect(await a.locate(first!.id)).toMatchObject({ lat: 5.6212, lng: -0.1735, town: 'Accra', country: 'GH' })
    const m = saying(answers.geoapifyMatrix)
    expect(await osmPlaces({ geoapifyKey: KEY }, m.fetcher).roads(accra, [senchi, ada])).toEqual([{ minutes: 93, km: 86.5 }, null])
    expect(m.asked[0]!.body).toMatchObject({ mode: 'drive', sources: [{ location: [-0.187, 5.6037] }] })
  })
})

describe('when a company fails', () => {
  const all = (fetcher: PlaceFetch) => [mapboxPlaces({ token: KEY, fetcher }), googlePlaces({ key: KEY, fetcher }), osmPlaces({ geoapifyKey: KEY }, fetcher)]
  it('gives a code, and never the key, the address or what was typed', async () => {
    for (const a of all(async (url) => { throw new Error(`could not reach ${url} for my house`) })) {
      const e = await a.suggest('my house', {}).catch(x => x)
      expect(e).toBeInstanceOf(PlaceProblem)
      expect(`${e.message} ${e.stack} ${JSON.stringify(e)}`).not.toMatch(/a-key-that|my house|https?:/)
      expect(e.code).toBe('failed')
    }
    for (const a of all(saying({ error: { message: `bad key ${KEY}` } }, 403).fetcher)) expect(await a.suggest('x', {}).catch(x => [x.code, x.status, x.message])).toEqual(['failed', 403, 'place provider: failed 403'])
  })
  it('an answer in a shape we don\'t know is no answer, not a crash', async () => {
    for (const a of all(saying({}).fetcher)) {
      expect(await a.suggest('x', {})).toEqual([])
      expect(await a.roads(accra, [senchi])).toEqual([null])
    }
  })
})

describe('what comes back from the guest\'s page', () => {
  it('an id that holds a place is read as a stranger\'s', () => {
    const p = { name: 'Accra Mall', lat: 5.62123456, lng: -0.1735, town: 'Accra', region: null, country: 'GH' }
    expect(placeInId(idWithPlace(p))).toMatchObject({ name: 'Accra Mall', lat: 5.62123, town: 'Accra', region: null })
    for (const bad of ['', 'x', Buffer.from('[]').toString('base64url'), Buffer.from('["a",999,0]').toString('base64url'), Buffer.from('["a","5","0"]').toString('base64url')]) expect(placeInId(bad), bad).toBeNull()
    expect(placeInId(Buffer.from(JSON.stringify(['a'.repeat(500), 1, 1, {}, 3])).toString('base64url'))).toMatchObject({ name: 'a'.repeat(80), town: null, region: null })
  })
  it('knows a GhanaPost GPS address, with its dashes or not', () => {
    expect(['GA-183-8164', 'ga 183 8164', 'GA1838164', ' AK-0395-6028 '].map(ghanaPostCode)).toEqual(['GA-183-8164', 'GA-183-8164', 'GA-183-8164', 'AK-0395-6028'])
    for (const no of ['Accra', 'GA-18-8164', '0244123456', 'East Legon 12', '']) expect(ghanaPostCode(no), no).toBeNull()
  })
  it('tidies what was typed, and rounds a start to about a kilometre', () => {
    expect(tidyTyped(`  Accra \n  Mall ${'x'.repeat(100)}`)).toHaveLength(80)
    expect(roughly({ lat: 5.60372, lng: -0.18696 })).toEqual({ lat: 5.6, lng: -0.19 })
    expect(nearlySame({ lat: 6.21049, lng: 0.08051 })).toEqual({ lat: 6.21, lng: 0.081 })
  })
})

describe('the Near you sheet and Home', () => {
  const mall = { slug: null, name: 'Accra Mall', lat: 5.62, lng: -0.17, spot: true as const }
  const tema = { slug: null, name: 'Tema', lat: 5.67, lng: -0.02, found: true as const, km: 1 }
  it('ask for the road from a start chosen by name, and from Near me only with the company the sheet named (D468)', () => {
    expect(roadStart(mall, 'google')).toEqual({ lat: 5.62, lng: -0.17 })
    expect(roadStart({ ...tema, told: 'google' }, 'google')).toEqual({ lat: 5.67, lng: -0.02 })
    // Kept from before a company was chosen, from under another one, and with our own list
    expect([roadStart(tema, 'google'), roadStart({ ...tema, told: 'google' }, 'mapbox'), roadStart({ ...tema, told: 'google' }, null), roadStart(tema, null), roadStart(null, 'google')]).toEqual([null, null, null, null, null])
  })
  it('send no phone\'s place with the words typed', () => {
    expect([chosenStart(mall), chosenStart({ ...tema, told: 'google' }), chosenStart(null)]).toEqual([{ lat: 5.62, lng: -0.17 }, null, null])
  })
  it('the phone keeps which company was named, and nothing else in its place', () => {
    expect(keptPlace(JSON.stringify({ ...tema, told: 'google' }))).toEqual({ ...tema, told: 'google' })
    expect([keptPlace(JSON.stringify(tema)), keptPlace(JSON.stringify({ ...tema, told: '<b>' })), keptPlace(JSON.stringify({ ...tema, told: 1 }))]).toEqual([tema, tema, tema])
  })
  it('order things by the real road where it is known, and by our estimate where it isn\'t', () => {
    const items = [{ slug: 'ada', place: ada }, { slug: 'senchi', place: senchi }, { slug: 'nowhere', place: null }]
    expect(byTravel(items, accra).map(x => x.slug)).toEqual(['senchi', 'ada', 'nowhere'])
    expect(byTravel(items, accra, ROAD_DEFAULTS, { ada: 60, senchi: 95 }).map(x => [x.slug, x.minutes])).toEqual([['ada', 60], ['senchi', 95], ['nowhere', null]])
    expect(byTravel(items, accra, ROAD_DEFAULTS, { ada: 60 }).map(x => x.minutes)).toEqual([60, travelMinutes(accra, senchi), null])
  })
  it('say "at" a landmark, and the phone keeps that it is one', () => {
    expect(startWords(mall)).toBe('at Accra Mall')
    expect(keptPlace(JSON.stringify(mall))).toEqual(mall)
  })
})

describe('who answers', () => {
  it('our own list, until a company is chosen and its key is there', () => {
    expect(PLACE_RULES.defaults.provider).toBe('builtin')
    expect((PLACE_RULES.fields[0] as { options: Array<{ value: string }> }).options.map(o => o.value)).toEqual([...PLACE_PROVIDERS])
    for (const p of PLACE_PROVIDERS) expect(placeCompany(p, {}), p).toBeNull()
    expect(placeCompany('google', { mapboxToken: KEY })).toBeNull()
    expect(placeCompany('osm', { osmSearchUrl: 'http://photon.internal' })).toBeNull()
    expect(placeCompany('osm', { osmSearchUrl: 'file:///etc', osmRoadsUrl: 'http://osrm.internal' })).toBeNull()
    expect(placesNowOf(null)).toEqual({ on: false, provider: 'builtin', company: null, name: null, credit: null })
  })
  it('names the company that hears what is typed, and nobody when the server is ours', () => {
    const now = (...a: Parameters<typeof placeCompany>) => placesNowOf(placeCompany(...a))
    expect(now('google', { googleKey: KEY })).toEqual({ on: true, provider: 'google', company: 'google', name: 'Google', credit: 'Google Maps' })
    expect(now('osm', { geoapifyKey: KEY }).name).toBe('Geoapify')
    expect(placeCompany('osm', { osmSearchUrl: 'http://photon.internal/', osmRoadsUrl: 'http://osrm.internal', geoapifyKey: KEY })).toMatchObject({ ours: true, now: { on: true, name: null } })
    expect(JSON.stringify(now('mapbox', { mapboxToken: KEY }))).not.toContain(KEY)
  })
  it('keeps only what each company\'s terms allow (read 30 December 2026)', () => {
    expect(PLACE_TERMS.google).toEqual({ suggestions: 0, points: 29, roads: 0, onPhone: false })
    expect(PLACE_TERMS.mapbox).toMatchObject({ suggestions: 0, points: 0, roads: 0, onPhone: false })
    expect(PLACE_TERMS.osm).toMatchObject({ suggestions: null, points: null, roads: null, onPhone: true })
  })
})
