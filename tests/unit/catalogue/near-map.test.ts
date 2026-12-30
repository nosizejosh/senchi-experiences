/**
 * Near you says where you are (#889, D382): the towns, the name a spot gets,
 * the road drawn from it, and the map's sums.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fromTown, nameSpot, searchTowns, TOWNS, townsAround } from '../../../layers/catalogue/app/lib/ghanaTowns'
import { GHANA_MAP } from '../../../layers/catalogue/app/lib/ghanaMap'
import { CLOSEST, FURTHEST, fromUnits, keepView, labelsFor, MAP_TILES, pixelsOf, placeAt, tilesFor, toUnits } from '../../../layers/catalogue/app/lib/nearMap'
import { roadStops, roadX } from '../../../layers/catalogue/app/lib/nearRoad'
import { ROAD_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'
import { AIRPORT_SLUG, inAccra, keptPlace, leavesAccra, placeWords, roadReaches, roundSpot, START_PLACES, startPlace, startWords, straightKm, travelMinutes } from '../../../layers/catalogue/shared/utils/nearYou'

/** Rings of an SVG path made of absolute M and relative l */
const rings = (d: string) => d.split('M').filter(Boolean).map((part) => {
  const [first, ...rest] = part.replace('z', '').split('l')
  let [x, y] = first!.split(' ').map(Number) as [number, number]
  return [[x, y], ...rest.map((s) => { const [dx, dy] = s.split(' ').map(Number) as [number, number]; x += dx; y += dy; return [x, y] })] as Array<[number, number]>
})
const inRing = (r: Array<[number, number]>, x: number, y: number) => r.reduce((is, [x1, y1], i) => { const [x2, y2] = r.at(i - 1)!; return (y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1 ? !is : is }, false)

describe('the towns', () => {
  it('each is named once and sits in Ghana, within 6 km of the drawing\'s edge', () => {
    expect(new Set(TOWNS.map(t => t.name)).size).toBe(TOWNS.length)
    expect(TOWNS.length).toBeGreaterThan(110)
    const land = rings(GHANA_MAP.ghana)
    const out = TOWNS.filter((t) => {
      const { x, y } = toUnits(t)
      return !land.some(r => inRing(r, x, y)) && Math.min(...land.flat().map(([a, b]) => Math.hypot(a - x, b - y))) > 5.5
    })
    expect(out.map(t => t.name)).toEqual([])
  })
  it('the corridor\'s towns are in their order on the road, on the right side of the meridian', () => {
    const at = (n: string) => TOWNS.find(t => t.name === n)!
    expect(['Tema', 'Afienya', 'Kpong', 'Senchi', 'Atimpoku', 'Akosombo'].map(at).every((t, i, a) => !i || t.lat > a[i - 1]!.lat)).toBe(true)
    expect(at('Dodowa').lng).toBeLessThan(0)
    expect(at('Atimpoku').lng).toBeGreaterThan(0)
    expect(straightKm(at('Atimpoku'), at('Senchi'))).toBeLessThan(5)
  })
  it('agrees with every starting place, and never has the airport', () => {
    for (const p of START_PLACES.filter(p => !p.airport)) expect(straightKm(p, TOWNS.find(t => t.name === p.name)!), p.name).toBeLessThan(1)
    expect(TOWNS.some(t => /kotoka|airport/i.test(t.name))).toBe(false)
  })
})

describe('what a spot is called', () => {
  const named = (lat: number, lng: number) => { const f = nameSpot({ lat, lng }, ROAD_DEFAULTS.nameWithinKm); return placeWords(f, ROAD_DEFAULTS.outKm) }
  it('the nearest town, how far out from 5 km, and your area beyond 25', () => {
    expect(named(5.67, -0.02)).toBe('Near Tema')
    expect(named(5.64, -0.16)).toBe('Near East Legon')
    expect(named(5.88, -0.1)).toBe('Near Dodowa')
    expect(named(6.0, 0.1)).toBe('Near Somanya, 17 km out')
    expect(named(8.6, -1.2)).toBe('From your area')
    // London: nowhere near
    expect(named(51.5, -0.12)).toBe('From your area')
  })
  it('at Kotoka it is a town, never the airport, so no airport pick-up is put on a plan', () => {
    const kotoka = startPlace(AIRPORT_SLUG)!
    const f = nameSpot({ lat: 5.61, lng: -0.17 }, 25)
    expect(straightKm(kotoka, f)).toBeLessThan(1)
    expect([f.slug, f.name]).toEqual([null, 'Accra'])
  })
  it('a place they chose reads From; in a sentence, near, in or at', () => {
    const tema = fromTown(TOWNS.find(t => t.name === 'Tema')!)
    expect([tema.slug, placeWords(tema, 5), startWords(tema)]).toEqual(['tema', 'From Tema', 'in Tema'])
    expect(fromTown(TOWNS.find(t => t.name === 'Dodowa')!)).toEqual({ slug: null, name: 'Dodowa', lat: 5.883, lng: -0.098 })
    expect(startWords(nameSpot({ lat: 5.67, lng: -0.02 }, 25))).toBe('near Tema')
    expect(startWords({ ...startPlace(AIRPORT_SLUG)! })).toBe('at Kotoka airport')
  })
  it('one tap puts a wrong guess right: the towns nearby, closest first, without its own', () => {
    expect(townsAround({ lat: 5.67, lng: -0.02, name: 'Tema' }, 4).map(t => t.name)).toEqual(['Lashibi', 'Ashaiman', 'Tema New Town', 'Sakumono'])
  })
  it('typing finds a town by any of its words, the airport too, and nothing for nonsense', () => {
    expect(searchTowns('ako', 6).map(t => t.name)).toEqual(['Akosombo'])
    expect(searchTowns('LEGON', 6).map(t => t.name)).toEqual(['Legon', 'East Legon'])
    expect(searchTowns('kotoka', 6).map(t => t.name)).toEqual(['Kotoka airport'])
    expect(searchTowns('te', 6).map(t => t.name)).toEqual(['Tema', 'Techiman', 'Teshie', 'Tema New Town', 'Tepa'])
    expect(searchTowns('te', 2, startPlace('kumasi')).map(t => t.name)).toEqual(['Techiman', 'Tema'])
    expect(searchTowns('zzz', 6)).toEqual([])
    expect(searchTowns(' .* ', 6)).toEqual([])
  })
})

describe('what the phone kept', () => {
  it('comes back as it was, so a reload changes no times; rubbish is nothing kept', () => {
    const f = nameSpot({ lat: 5.88, lng: -0.1 }, 25)
    expect(keptPlace(JSON.stringify(f))).toEqual(f)
    expect(keptPlace(JSON.stringify(startPlace('ho')))).toEqual({ slug: 'ho', name: 'Ho', lat: 6.6008, lng: 0.4713 })
    for (const bad of [null, '', '{', '7', '"x"', '[]', '{"lat":"x","lng":1}', '{"slug":"tema"}']) expect(keptPlace(bad), String(bad)).toBeNull()
  })
  it('a spot kept before places had names is your area until the sheet names it', () => {
    expect(keptPlace('{"slug":null,"name":"where you are","lat":5.67,"lng":-0.02}')).toEqual({ slug: null, name: 'your area', lat: 5.67, lng: -0.02, found: true, km: null })
  })
})

describe('Senchi is where Senchi is (#975)', () => {
  const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'))
  const senchi = TOWNS.find(t => t.name === 'Senchi')!
  const stays = read('seeds/test-stays.json').hostUnits as { slug: string, place: { lat: number, lng: number } }[]
  it('the retreat is by Senchi town, on its Kpong side, and goes by Senchi', () => {
    for (const s of stays) {
      expect(straightKm(s.place, senchi), s.slug).toBeLessThan(2)
      expect(s.place.lat, s.slug).toBeLessThan(senchi.lat)
      expect(nameSpot(s.place, 25).name, s.slug).toBe('Senchi')
    }
  })
  it('its exact spot is never in the seeds: a stay\'s point is public', () => {
    for (const s of stays) expect(roundSpot(s.place.lat, s.place.lng), s.slug).toEqual({ lat: s.place.lat, lng: s.place.lng })
  })
  it('partners said to be at Senchi are at Senchi', () => {
    const all = [...readFileSync('seeds/partners.json', 'utf8').matchAll(/"lat": ([\d.]+), "lng": ([\d.]+), "note": "Senchi/g)]
    expect(all.length).toBeGreaterThan(0)
    for (const m of all) expect(straightKm({ lat: Number(m[1]), lng: Number(m[2]) }, senchi)).toBeLessThan(1)
  })
})

describe('Accra, and too far to drive (D382)', () => {
  const town = (n: string) => TOWNS.find(t => t.name === n)!
  const km = ROAD_DEFAULTS.accraKm
  it('every part of Accra is Accra, whatever Near me calls it; Tema, Kasoa and Dodowa are not', () => {
    for (const n of ['Accra', 'Osu', 'Legon', 'East Legon', 'Dome', 'Awoshie', 'Madina', 'Teshie', 'Adenta']) expect(inAccra(town(n), km), n).toBe(true)
    expect(inAccra(startPlace(AIRPORT_SLUG)!, km)).toBe(true)
    for (const n of ['Tema', 'Kasoa', 'Dodowa', 'Ashaiman', 'Kumasi']) expect(inAccra(town(n), km), n).toBe(false)
  })
  it('Friday evenings are mentioned leaving Accra or Tema, by name or by Near me, and nowhere else', () => {
    for (const p of [startPlace('accra')!, startPlace('tema')!, startPlace(AIRPORT_SLUG)!, town('Madina'), nameSpot({ lat: 5.67, lng: -0.02 }, 25)]) expect(leavesAccra(p, km)).toBe(true)
    for (const n of ['Koforidua', 'Ho', 'Kumasi', 'Akosombo']) expect(leavesAccra(town(n), km), n).toBe(false)
  })
  it('a road reaches from Ghana and next door, not from London, New York or Lagos; one kept from there is dropped', () => {
    for (const t of TOWNS) expect(roadReaches(t), t.name).toBe(true)
    expect([{ lat: 6.13, lng: 1.22 }, { lat: 5.35, lng: -4.0 }, { lat: 12.37, lng: -1.52 }].map(roadReaches)).toEqual([true, true, true])
    for (const p of [{ lat: 51.5, lng: -0.12 }, { lat: 40.7, lng: -74 }, { lat: 6.5, lng: 3.4 }]) expect(roadReaches(p)).toBe(false)
    expect(keptPlace('{"slug":null,"name":"where you are","lat":51.5,"lng":-0.12}')).toBeNull()
  })
})

describe('the road from here', () => {
  const senchi = { lat: 6.21, lng: 0.08 }
  const cruise = { name: 'Island cruise', place: { lat: 6.2959, lng: 0.051 } }
  const from = { lat: 5.67, lng: -0.02 }
  it('gathers things by town, furthest first, with the time the cards show', () => {
    expect(roadStops([{ name: 'Lunch', place: senchi }, cruise, { name: 'Dinner', place: senchi }, { name: 'Nowhere yet', place: null }], from, ROAD_DEFAULTS)).toEqual([
      { name: 'Akosombo', minutes: travelMinutes(from, cruise.place), what: 'Island cruise', town: { name: 'Akosombo', lat: 6.296, lng: 0.051 } },
      { name: 'Senchi', minutes: travelMinutes(from, senchi), what: 'Lunch and 1 more', town: { name: 'Senchi', lat: 6.221, lng: 0.087 } }
    ])
  })
  it('counts the stays after what is on, and a town may have only stays (#1270, D470)', () => {
    const stay = (name: string, place: { lat: number, lng: number }) => ({ name, kind: 'stay_night', place })
    const stops = roadStops([{ name: 'Lunch', kind: 'meal', place: senchi }, stay('F2', senchi), stay('F3', senchi), stay('Chalet', cruise.place)], from, ROAD_DEFAULTS)
    expect(stops.map(s => [s.name, s.what])).toEqual([['Akosombo', '1 stay'], ['Senchi', 'Lunch, 2 stays']])
  })
  it('the road leans one way, so it never runs under a stop\'s words', () => {
    for (const count of [1, 2, 3]) for (let i = 0; i < count; i++) expect(roadX(i, count)).toBeGreaterThan(roadX(i + 1, count))
  })
  it('keeps the three nearest, and a thing by no town goes by its own name', () => {
    const far = { name: 'A camp', place: { lat: 8.6, lng: -1.2 } }
    const list = [far, cruise, { name: 'Lunch', place: senchi }, { name: 'Ho walk', place: { lat: 6.6, lng: 0.47 } }]
    expect(roadStops(list, from, ROAD_DEFAULTS).map(s => s.name)).toEqual(['Ho', 'Akosombo', 'Senchi'])
    expect(roadStops([far], from, ROAD_DEFAULTS)).toEqual([{ name: 'A camp', minutes: travelMinutes(from, far.place), what: '', town: null }])
  })
})

describe('the map', () => {
  const [w, h] = [390, 340]
  const v = keepView({ ...toUnits({ lat: 5.8, lng: -0.05 }), across: 70 })
  it('a tap means the place under it: there and back within a metre or so', () => {
    for (const t of TOWNS) {
      const back = fromUnits(toUnits(t))
      expect(Math.abs(back.lat - t.lat) + Math.abs(back.lng - t.lng)).toBeLessThan(1e-9)
    }
    const p = pixelsOf(v, startPlace('tema')!, w, h)
    const got = placeAt(v, p.x, p.y, w, h)
    expect([got.lat.toFixed(4), got.lng.toFixed(4)]).toEqual(['5.6698', '-0.0166'])
  })
  it('the lake is where the dam is, and the sea starts just south of Accra', () => {
    const near = (d: string, p: { lat: number, lng: number }) => { const u = toUnits(p); return Math.min(...rings(d).flat().map(([x, y]) => Math.hypot(x - u.x, y - u.y))) }
    expect(near(GHANA_MAP.lake, { lat: 6.3, lng: 0.06 })).toBeLessThan(6)
    const onLand = (p: { lat: number, lng: number }) => { const u = toUnits(p); return rings(GHANA_MAP.ghana).some(r => inRing(r, u.x, u.y)) }
    expect([onLand({ lat: 5.6, lng: -0.19 }), onLand({ lat: 5.48, lng: -0.19 })]).toEqual([true, false])
  })
  it('land, not sea, at every edge the map can reach inland', () => {
    // Burkina Faso to the north, Benin and Ivory Coast either side, at the corners of the furthest view
    const all = [...rings(GHANA_MAP.neighbours), ...rings(GHANA_MAP.ghana)]
    for (const p of [{ lat: 12.4, lng: -1 }, { lat: 9, lng: 3.2 }, { lat: 8, lng: -5.8 }]) { const u = toUnits(p); expect(all.some(r => inRing(r, u.x, u.y)), JSON.stringify(p)).toBe(true) }
  })
  it('stays over Ghana and inside its zoom', () => {
    expect(keepView({ x: -900, y: 9000, across: 1 })).toEqual({ x: 60, y: 740, across: CLOSEST })
    expect(keepView({ x: 300, y: 300, across: 9999 }).across).toBe(FURTHEST)
  })
  it('names never lie over each other, and the big towns win', () => {
    for (const across of [CLOSEST, 70, 130, FURTHEST]) {
      const l = labelsFor(TOWNS, { ...v, across }, w, h)
      expect(l.length, String(across)).toBeGreaterThan(1)
      for (const a of l) for (const b of l) if (a !== b) expect(Math.abs(a.y - b.y) > 20 || a.x + 18 + a.name.length * 8 < b.x || b.x + 18 + b.name.length * 8 < a.x, `${across}: ${a.name}, ${b.name}`).toBe(true)
    }
    // None under the pin, whose foot is on the place
    const pin = pixelsOf(v, startPlace('tema')!, w, h)
    for (const l of labelsFor(TOWNS, v, w, h, pin)) expect(l.x + 18 + l.name.length * 8 < pin.x - 19 || l.x > pin.x + 19 || l.y + 10 < pin.y - 49 || l.y - 10 > pin.y - 7, l.name).toBe(true)
    expect(labelsFor(TOWNS, { ...v, across: 70 }, w, h).map(t => t.name)).toEqual(expect.arrayContaining(['Accra', 'Tema']))
  })
})

describe('swapping in a map company (D382)', () => {
  const t = { url: 'https://tiles.example/{z}/{x}/{y}.png', credit: '© Example', company: 'Example Maps', size: 256, maxZoom: 18 }
  it('its pictures cover the map and lie on the same places as our drawing', () => {
    const [w, h] = [390, 340]
    const v = keepView({ ...toUnits({ lat: 5.8, lng: -0.05 }), across: 70 })
    const list = tilesFor(v, w, h, t)
    expect(Math.min(...list.map(i => i.left))).toBeLessThanOrEqual(0)
    expect(Math.max(...list.map(i => i.left + i.size))).toBeGreaterThanOrEqual(w)
    expect(Math.min(...list.map(i => i.top))).toBeLessThanOrEqual(0)
    expect(Math.max(...list.map(i => i.top + i.size))).toBeGreaterThanOrEqual(h)
    // Tema's tile by the published formula (wiki.openstreetmap.org/wiki/Slippy_map_tilenames), and where in it Tema is
    const tema = startPlace('tema')!
    const z = Number(list[0]!.key.split('/')[0])
    const n = 2 ** z
    const fx = (tema.lng + 180) / 360 * n
    const rad = tema.lat * Math.PI / 180
    const fy = (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 * n
    const tile = list.find(i => i.key === `${z}/${Math.floor(fx)}/${Math.floor(fy)}`)!
    expect(tile.src).toBe(`https://tiles.example/${z}/${Math.floor(fx)}/${Math.floor(fy)}.png`)
    const p = pixelsOf(v, tema, w, h)
    expect(Math.abs(tile.left + (fx % 1) * tile.size - p.x)).toBeLessThan(0.5)
    expect(Math.abs(tile.top + (fy % 1) * tile.size - p.y)).toBeLessThan(0.5)
  })
  it('the sheet calls the map our own drawing only while it is', () => {
    expect(readFileSync('layers/catalogue/app/components/NearYouSheet.vue', 'utf8')).toMatch(/<p v-if="!MAP_TILES"[^>]*>The map is my own drawing/)
  })
  it('the privacy notice says whose map it is', () => {
    const notice = readFileSync('app/pages/privacy.vue', 'utf8')
    if (MAP_TILES) {
      expect(notice).toContain((MAP_TILES as { company: string }).company)
      expect(notice).not.toContain('our own drawing')
    }
    else expect(notice).toContain('the map you can set your place on is our own drawing')
  })
})

describe('nothing about where a guest is leaves the phone (D382)', () => {
  it('none of these files makes a request', () => {
    for (const f of ['components/NearYouSheet.vue', 'components/NearYouMap.vue', 'lib/ghanaTowns.ts', 'lib/nearMap.ts', 'lib/nearRoad.ts']) expect(readFileSync(`layers/catalogue/app/${f}`, 'utf8'), f).not.toMatch(/\$fetch|useFetch|fetch\(|sendBeacon|XMLHttpRequest/)
  })
})
