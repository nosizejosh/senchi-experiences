#!/usr/bin/env node
/**
 * Which map company should find places and roads? (#1270, D467)
 *
 * Asks each one that has a key the same twenty things a guest in Ghana might
 * type, through the site's own adapters (bundled from the code, not copied),
 * and prints a table to paste into docs/code/79-places.md: what it found within
 * reach of where the place is, the minutes by road from Accra to Senchi and to
 * Ada Foah, and what it would cost a month at its published prices.
 *
 * Usage (Node 22; PowerShell):
 *   $env:NUXT_PLACES_MAPBOX_TOKEN = Read-Host "Mapbox token"
 *   $env:NUXT_PLACES_GOOGLE_KEY = Read-Host "Google key"
 *   $env:NUXT_PLACES_GEOAPIFY_KEY = Read-Host "Geoapify key"
 *   node scripts/place-providers.mjs
 * …or NUXT_PLACES_OSM_SEARCH_URL and NUXT_PLACES_OSM_ROADS_URL for our own
 * OpenStreetMap server. One without a key is left out of the first table and
 * said to be. About 25 look-ups a company, and up to
 * about 120 for Google, inside every free allowance.
 * --each prints what each found, line by line. --stops 3: how many different
 * places a whole search works out roads to (three in the catalogue today). Keys are never printed, and a
 * company's answers are never written to a file: its terms don't allow it.
 */
import { build } from 'esbuild'

const args = process.argv.slice(2)
const value = (n, otherwise) => args.includes(`--${n}`) ? Number(args[args.indexOf(`--${n}`) + 1]) || otherwise : otherwise
const STOPS = value('stops', 3)
/** Letters typed with a pause between, before the right line shows */
const TYPED = value('typed', 4)

/**
 * Where each is, roughly, and how near an answer has to be to count: from our
 * own list, the catalogue or well-known maps, so a wrong country or a street
 * with the same name fails and a pin at the other gate doesn't.
 */
const QUERIES = [
  ['Accra Mall', 5.621, -0.173, 2], ['Kempinski Accra', 5.557, -0.197, 2], ['Osu Oxford Street', 5.557, -0.182, 2], ['Aburi Botanical Gardens', 5.851, -0.174, 3],
  ['Shai Hills', 5.93, 0.05, 15], ['Senchi', 6.221, 0.087, 6], ['Kotoka Airport', 5.605, -0.167, 3], ['Ada Foah', 5.783, 0.633, 6], ['Labadi Beach', 5.561, -0.143, 3],
  ['Kakum', 5.35, -1.38, 15], ['Cape Coast Castle', 5.104, -1.241, 2], ['Akosombo Dam', 6.3, 0.06, 4], ['Dodi Island', 6.37, 0.1, 15], ['Legon', 5.65, -0.185, 4],
  ['East Legon', 5.636, -0.159, 4], ['Madina', 5.67, -0.165, 4], ['Kumasi Kejetia', 6.698, -1.623, 3], ['Tamale', 9.401, -0.839, 10], ['Wli Falls', 7.12, 0.59, 8],
  // Somewhere in Accra by its first letters: read the answer, don't trust the tick
  ['GA-183-8164', 5.58, -0.22, 20]
]
const ACCRA = { lat: 5.6037, lng: -0.187 }
/** Senchi's is the brief's (D275). Ada Foah's is a driver's rule of thumb, for Josh to put right */
const ROADS = [['Senchi', { lat: 6.21, lng: 0.08 }, 90], ['Ada Foah', { lat: 5.783, lng: 0.633 }, 120]]

/* Published prices, US dollars a thousand, read on 30 December 2026: [up to, price]. docs/code/79-places.md has the pages */
const PRICES = {
  googleTyped: [[10_000, 0], [100_000, 2.83], [500_000, 2.27], [1_000_000, 1.7], [5_000_000, 0.85], [Infinity, 0.21]],
  googleEach: [[10_000, 0], [100_000, 5], [500_000, 4], [1_000_000, 3], [5_000_000, 1.5], [Infinity, 0.38]],
  mapboxTyped: [[100_000, 0], [500_000, 0.75], [1_000_000, 0.6], [Infinity, 0.45]],
  mapboxRoads: [[100_000, 0], [500_000, 2], [1_000_000, 1.6], [Infinity, 1.2]],
  searchBox: [[500, 0], [100_000, 3], [500_000, 2.75], [Infinity, 2.5]]
}
/** Geoapify's plans: credits a day, dollars a month; one credit a look-up, and here one a road */
const GEOAPIFY = [[3000, 0], [10_000, 59], [25_000, 109], [50_000, 179], [100_000, 299], [250_000, 609]]
const tiered = (n, tiers) => {
  let [cost, from] = [0, 0]
  for (const [to, price] of tiers) {
    if (n <= from) break
    cost += (Math.min(n, to) - from) / 1000 * price
    from = to
  }
  return cost
}
const geoapify = n => GEOAPIFY.find(([daily]) => n / 30 <= daily)?.[1] ?? Infinity
/** A month of `n` searches: `typed` questions, `chosen` places and `roads` for each */
const COSTS = {
  'Google': (n, q) => tiered(n * q.typed, PRICES.googleTyped) + tiered(n * q.chosen, PRICES.googleEach) + tiered(n * q.roads, PRICES.googleEach),
  'Mapbox (Geocoding)': (n, q) => tiered(n * q.typed, PRICES.mapboxTyped) + tiered(n * Math.max(2, q.roads), PRICES.mapboxRoads),
  'Mapbox (Search Box)': (n, q) => tiered(n, PRICES.searchBox) + tiered(n * Math.max(2, q.roads), PRICES.mapboxRoads),
  'OpenStreetMap, Geoapify': (n, q) => geoapify(n * (q.typed + q.roads)),
  'OpenStreetMap, our own server': () => 10,
  'Our own list': () => 0
}
const dollars = x => x === Infinity ? 'ask them' : x === 0 ? '0' : `about ${Math.round(x).toLocaleString('en-GB')}`

const out = await build({
  stdin: { resolveDir: process.cwd(), loader: 'ts', contents: `
    export { placeCompany } from './layers/catalogue/server/utils/placeEnv'
    export { builtinPlaces } from './layers/catalogue/server/places/builtin'
    export { ROAD_DEFAULTS } from './layers/catalogue/shared/utils/plannerDefaults'
    export { straightKm } from './layers/catalogue/shared/utils/nearYou'` },
  bundle: true, platform: 'node', format: 'esm', target: 'node22', write: false, logLevel: 'error'
})
const { placeCompany, builtinPlaces, ROAD_DEFAULTS, straightKm } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)

const e = process.env
const mapboxToken = e.NUXT_PLACES_MAPBOX_TOKEN
const own = { osmSearchUrl: e.NUXT_PLACES_OSM_SEARCH_URL, osmRoadsUrl: e.NUXT_PLACES_OSM_ROADS_URL }
/** Mapbox's Search Box isn't an adapter: here only to see whether it finds the landmarks its Geocoding no longer has. https://docs.mapbox.com/api/search/search-box/ */
const searchBox = {
  async suggest(q) {
    const r = await fetch(`https://api.mapbox.com/search/searchbox/v1/forward?${new URLSearchParams({ q, country: 'gh', limit: '5', proximity: `${ACCRA.lng},${ACCRA.lat}`, access_token: mapboxToken })}`)
    if (!r.ok) throw Object.assign(new Error('refused'), { code: `failed ${r.status}` })
    return ((await r.json()).features ?? []).map(f => ({ id: f.geometry.coordinates, name: f.properties?.name ?? '' }))
  },
  locate: async id => ({ lng: id[0], lat: id[1] })
}
const COMPANIES = [
  ['Google', placeCompany('google', { googleKey: e.NUXT_PLACES_GOOGLE_KEY })?.adapter],
  ['Mapbox (Geocoding)', placeCompany('mapbox', { mapboxToken })?.adapter],
  ['Mapbox (Search Box)', mapboxToken ? searchBox : undefined],
  ['OpenStreetMap, Geoapify', placeCompany('osm', { geoapifyKey: e.NUXT_PLACES_GEOAPIFY_KEY })?.adapter],
  ['OpenStreetMap, our own server', placeCompany('osm', own)?.adapter],
  ['Our own list', builtinPlaces(ROAD_DEFAULTS)]
]

const rows = []
for (const [name, a] of COMPANIES) {
  if (!a) {
    rows.push(`| ${name} | not asked: no key here | | | |`)
    continue
  }
  const missed = []
  let hits = 0
  let trouble = null
  for (const [q, lat, lng, km] of QUERIES) {
    const session = crypto.randomUUID()
    try {
      // The first line is what a guest takes; any of the five is a hit, as they can see them all
      let found = null
      for (const s of await a.suggest(q, { near: ACCRA, session })) {
        const p = await a.locate(s.id, { session })
        const away = p ? straightKm(p, { lat, lng }) : Infinity
        if (away <= km) { found = { ...s, away }; break }
      }
      if (found) hits++
      else missed.push(q)
      if (args.includes('--each')) console.log(`${name} · ${q}: ${found ? `${found.name}, ${found.away.toFixed(1)} km from where we have it` : 'nothing near it'}`)
    }
    catch (err) {
      trouble = err.code ?? 'failed'
      missed.push(q)
    }
  }
  const minutes = !a.roads ? ['as above', 'as above'] : await a.roads(ACCRA, ROADS.map(r => r[1])).then(r => r.map((x, i) => x ? `${x.minutes} (${x.minutes >= ROADS[i][2] ? '+' : ''}${x.minutes - ROADS[i][2]})` : 'no road'), err => [err.code ?? 'failed', ''])
  rows.push(`| ${name} | ${hits} of ${QUERIES.length}${trouble ? ` (${trouble})` : ''} | ${missed.join(', ') || 'none'} | ${minutes[0]} | ${minutes[1]} |`)
}
console.log(`\n**What each finds** (${new Date().toISOString().slice(0, 10)})\n`)
console.log(`| Who | Found of ${QUERIES.length} | Missed | Accra–Senchi, minutes (known: ${ROADS[0][2]}) | Accra–Ada Foah (about ${ROADS[1][2]}) |\n| --- | --- | --- | --- | --- |`)
console.log(rows.join('\n'))

for (const [title, q] of [['One look-up and one road a search, as #1270 costed it', { typed: 1, chosen: 0, roads: 1 }], [`A whole search as the site does it: ${TYPED} look-ups while typing, the place chosen, and roads to ${STOPS} different places`, { typed: TYPED, chosen: 1, roads: STOPS }]]) {
  console.log(`\n**${title}** (US$ a month, published prices)\n\n| Searches a month | ${Object.keys(COSTS).join(' | ')} |\n| --- |${' --- |'.repeat(Object.keys(COSTS).length)}`)
  for (const n of [10_000, 50_000, 200_000]) console.log(`| ${n.toLocaleString('en-GB')} | ${Object.values(COSTS).map(c => dollars(c(n, q))).join(' | ')} |`)
}
