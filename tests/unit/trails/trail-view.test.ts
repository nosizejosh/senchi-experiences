import { describe, expect, it } from 'vitest'
import { acrossOf, aimFrom, bearingTo, compassMatch, ease, farWords, isOpen, isWalking, laidAround, metresBetween, off, offScreen, pinsOn, placeAt, pointWords, trailNow, wayWords, type Fix } from '../../../layers/trails/app/lib/trailView'
import type { Treasure } from '../../../layers/trails/shared/utils/trail'

const rules = { found: 25, see: 400, water: 30, walkKmh: 2, clipSeconds: 20 }
const start = { lat: 6.24, lng: 0.095 }
const t = (id: string, bearing: number, metres: number, more: Partial<Treasure> = {}): Treasure => ({ id, kind: 'story', name: `Name ${id}`, hint: 'A hint', story: 'A story long enough to keep.', ...placeAt(start, bearing, metres), byWater: false, opens: null, closes: null, photo: null, audio: null, ...more })
const noon = new Date('2026-12-24T12:00:00Z')
const fix = (o: Partial<Fix> = {}): Fix => ({ ...start, accuracy: 8, speed: 0, at: noon.getTime(), ...o })
const now = (treasures: Treasure[], o: Partial<Parameters<typeof trailNow>[0]> = {}) => trailNow({ mode: 'walk', treasures, rules, fixes: [fix()], heading: 0, found: new Set(), at: noon, ...o })

describe('places and turns', () => {
  it('measures a known distance: Atimpoku to Akosombo, about 7.8 km', () => {
    // 0.0618° north and 0.0329° west: 6.87 km and 3.64 km
    expect(metresBetween({ lat: 6.2341, lng: 0.0839 }, { lat: 6.2959, lng: 0.051 }) / 1000).toBeCloseTo(7.78, 1)
  })
  it('knows north, east, south and west', () => {
    expect(bearingTo(start, { lat: 6.25, lng: 0.095 })).toBeCloseTo(0, 1)
    expect(bearingTo(start, { lat: 6.24, lng: 0.105 })).toBeCloseTo(90, 1)
    expect(bearingTo(start, { lat: 6.23, lng: 0.095 })).toBeCloseTo(180, 1)
    expect(bearingTo(start, { lat: 6.24, lng: 0.085 })).toBeCloseTo(270, 1)
  })
  it('turns the short way across north', () => {
    expect(off(350, 10)).toBe(20)
    expect(off(10, 350)).toBe(-20)
    expect(ease(350, 10, 0.5)).toBe(0)
    expect(ease(null, 370)).toBe(10)
  })
  it('puts a place back where it was asked to', () => {
    const p = placeAt(start, 225, 140)
    expect(metresBetween(start, p)).toBeCloseTo(140, 3)
    expect(bearingTo(start, p)).toBeCloseTo(225, 2)
  })
})

describe('which way the camera points', () => {
  it('upright, facing north, east and west', () => {
    expect(aimFrom(0, 90, 0).heading).toBeCloseTo(0)
    expect(aimFrom(270, 90, 0).heading).toBeCloseTo(90)
    expect(aimFrom(90, 90, 0).heading).toBeCloseTo(270)
    expect(aimFrom(0, 90, 0).pitch).toBeCloseTo(0)
  })
  it('tipped back looks up, tipped forward looks down', () => {
    expect(aimFrom(0, 120, 0).pitch).toBeCloseTo(30)
    expect(aimFrom(0, 60, 0).pitch).toBeCloseTo(-30)
    expect(aimFrom(0, 60, 0).heading).toBeCloseTo(0)
  })
  it('flat on a table it looks straight down', () => expect(aimFrom(123, 0, 0).pitch).toBeCloseTo(-90))
})

describe('an iPhone\'s compass', () => {
  // The phone's own frame started 70° off north, and its top edge really points at 40°
  const alpha = 360 - (40 - 70 + 360)
  it('ties the two together however the phone leans', () => {
    for (const beta of [0, 30, 69]) expect(compassMatch(alpha, beta, 40)).toBeCloseTo(70)
    // Leaning 15° sideways: matching the camera's heading instead would be 28° out
    const lean = aimFrom(alpha, 30, 15).heading
    expect(Math.abs(off(lean + compassMatch(alpha, 30, 40)!, aimFrom((alpha + 360 - 70) % 360, 30, 15).heading))).toBeLessThan(0.001)
    expect(Math.abs(off(lean, 40) - 70)).toBeGreaterThan(20)
  })
  it('doesn\'t trust it upright, when the top edge points at the sky', () => expect(compassMatch(alpha, 88, 40)).toBeNull())
})

describe('what is around', () => {
  it('sorts by distance and opens only what is within 25 m', () => {
    const r = now([t('faraway', 10, 300), t('nearby', 90, 20), t('justout', 180, 27)])
    expect(r.seen.map(s => s.id)).toEqual(['nearby', 'justout', 'faraway'])
    expect(r.seen.map(s => s.here)).toEqual([true, false, false])
    expect(r.here?.id).toBe('nearby')
  })
  it('offers one not found yet before a nearer one already found', () => {
    expect(now([t('aaaaaa', 0, 5), t('bbbbbb', 0, 15)], { found: new Set(['aaaaaa']) }).here?.id).toBe('bbbbbb')
  })
  it('says how far when nothing is in sight, and still names the next', () => {
    const r = now([t('aaaaaa', 0, 5000)])
    expect(r.seen).toEqual([])
    expect(r.awayMetres).toBeCloseTo(5000, 0)
    expect(r.next?.id).toBe('aaaaaa')
  })
  it('has nothing to say before the phone knows where it is', () => expect(now([t('aaaaaa', 0, 5)], { fixes: [] }).here).toBeNull())
  it('keeps an offer closed outside its hours, to the minute', () => {
    const lunch = t('aaaaaa', 0, 5, { opens: '12:00', closes: '15:00' })
    expect(now([lunch]).here?.id).toBe('aaaaaa')
    expect(isOpen(lunch, new Date('2026-12-24T11:59:59Z'))).toBe(false)
    expect(isOpen(lunch, new Date('2026-12-24T14:59:00Z'))).toBe(true)
    expect(isOpen(lunch, new Date('2026-12-24T15:00:00Z'))).toBe(false)
    expect(now([lunch], { at: new Date('2026-12-24T16:00:00Z') }).here).toBeNull()
  })
})

describe('when the camera must be off', () => {
  const wet = (m: number) => [t('wet', 0, m, { byWater: true })]
  it('near water: 30 m, plus all of what the place could be wrong by', () => {
    expect(now(wet(37)).cover).toBe('water')
    expect(now(wet(39)).cover).toBeNull()
    expect(now(wet(85), { fixes: [fix({ accuracy: 58 })] }).cover).toBe('water')
    expect(now(wet(90), { fixes: [fix({ accuracy: 58 })] }).cover).toBeNull()
  })
  it('whenever the phone doesn\'t know where it is: no place, an old one, a vague one', () => {
    expect(now(wet(500), { fixes: [] }).cover).toBe('place')
    expect(now(wet(500), { fixes: [fix({ at: noon.getTime() - 21_000 })] }).cover).toBe('place')
    expect(now(wet(500), { fixes: [fix({ at: noon.getTime() - 19_000 })] }).cover).toBeNull()
    expect(now(wet(500), { fixes: [fix({ accuracy: 61 })] }).cover).toBe('place')
    expect(now(wet(10), { fixes: [fix({ at: noon.getTime() - 60_000 })] }).cover).toBe('water') // the last word was water: keep it
    expect(now(wet(10), { fixes: [], mode: 'boat' }).cover).toBeNull()
    expect(now(wet(10), { fixes: [], practice: true }).cover).toBeNull()
  })
  it('while walking, by the phone\'s own speed: 2 km/h is 0.56 m/s', () => {
    expect(isWalking([fix({ speed: 0.6 })], 2)).toBe(true)
    expect(isWalking([fix({ speed: 0.5 })], 2)).toBe(false)
  })
  it('while walking, by how far it moved when it gives no speed', () => {
    const to = (m: number, s: number) => fix({ ...placeAt(start, 0, m), speed: null, at: noon.getTime() + s * 1000 })
    expect(isWalking([fix({ speed: null }), to(9, 5)], 2)).toBe(true) // 9 m less 4 in 5 s: 1 m/s
    expect(isWalking([fix({ speed: null }), to(5, 5)], 2)).toBe(false) // wandering while still
    expect(isWalking([fix({ speed: null })], 2)).toBe(false)
  })
  it('sees 4 km/h with a place every second, 10 m out, and stops within 10 seconds of standing still', () => {
    const every = (metres: (s: number) => number, until: number) => Array.from({ length: until + 1 }, (_, s) => fix({ ...placeAt(start, 0, metres(s)), accuracy: 10, speed: null, at: noon.getTime() + s * 1000 })).slice(-12)
    expect(isWalking(every(s => s * 1.11, 12), 2)).toBe(true)
    expect(isWalking(every(s => Math.min(s, 12) * 1.11, 22), 2)).toBe(false)
  })
  it('water wins over walking', () => expect(now(wet(10), { fixes: [fix({ speed: 2 })] }).cover).toBe('water'))
  it('a boat trip has no camera to close, and practice at home isn\'t near its water', () => {
    expect(now(wet(10), { mode: 'boat', fixes: [fix({ speed: 5 })] }).cover).toBeNull()
    expect(now(wet(10), { practice: true }).cover).toBeNull()
  })
})

describe('pins on the picture', () => {
  const shape = { width: 390, height: 844 }
  const level = { heading: 0, pitch: 0 }
  const pins = (list: Treasure[], aim = level) => pinsOn(now(list).seen, aim, shape, 400, 52)
  it('straight ahead is the middle; right is right; behind is not drawn', () => {
    expect(pins([t('ahead', 0, 100)])[0]!.x).toBeCloseTo(0.5)
    expect(pins([t('right', 15, 100)])[0]!.x).toBeGreaterThan(0.7)
    expect(pins([t('left', 345, 100)])[0]!.x).toBeLessThan(0.3)
    expect(pins([t('behind', 180, 100), t('side', 90, 100)])).toEqual([])
  })
  it('tipping the phone up moves pins down the picture', () => {
    const a = pins([t('ahead', 0, 100)])[0]!.y
    expect(pins([t('ahead', 0, 100)], { heading: 0, pitch: 10 })[0]!.y).toBeGreaterThan(a)
    expect(pins([t('ahead', 0, 100)], { heading: 0, pitch: -10 })[0]!.y).toBeLessThan(a)
  })
  it('near ones are bigger and drawn last, on top', () => {
    const p = pins([t('near', 0, 20), t('far', 2, 350)])
    expect(p.map(x => x.id)).toEqual(['far', 'near'])
    expect(p[1]!.size).toBeGreaterThan(p[0]!.size)
  })
  it('knows how much of the camera a tall screen shows', () => {
    const tall = { width: 390, height: 844 }
    // A 65° long side is all shown down the screen; across, the crop leaves about 33°
    expect(acrossOf({ width: 720, height: 1280 }, tall)).toBeCloseTo(32.8, 0)
    expect(acrossOf({ width: 1280, height: 720 }, { width: 1280, height: 720 })).toBeCloseTo(65)
    // Bigger video, same view
    expect(acrossOf({ width: 1080, height: 1920 }, tall)).toBeCloseTo(acrossOf({ width: 720, height: 1280 }, tall))
  })
  it('never draws one by the water', () => expect(pins([t('wet', 0, 200, { byWater: true })])).toEqual([]))
  it('counts what is off each side', () => {
    const seen = now([t('ahead', 0, 100), t('right', 100, 100), t('left', 200, 100), t('wet', 90, 200, { byWater: true })]).seen
    expect(offScreen(seen, pinsOn(seen, level, shape, 400, 52))).toEqual({ left: 1, right: 1 })
  })
})

describe('words', () => {
  it('distances', () => expect([0.3, 7.4, 143, 996, 2140, 12_400].map(farWords)).toEqual(['1 m', '7 m', '140 m', '1 km', '2.1 km', '12 km']))
  it('ways to turn', () => expect([5, -20, 60, -100, 170].map(wayWords)).toEqual(['Straight ahead', 'Straight ahead', 'Turn right', 'Turn left', 'Behind you']))
  it('compass points', () => expect([0, 44, 95, 350].map(pointWords)).toEqual(['north', 'north-east', 'east', 'north']))
})

it('practice lays every treasure around you, near enough to see, with no water or hours', () => {
  const laid = laidAround(Array.from({ length: 10 }, (_, i) => t(`t${i}`, 0, 9000, { byWater: true, opens: '01:00', closes: '02:00' })), start, 90)
  for (const x of laid) expect(metresBetween(start, x)).toBeLessThan(100)
  expect(bearingTo(start, laid[0]!)).toBeCloseTo(90, 1)
  expect(laid.every(x => !x.byWater && x.opens === null)).toBe(true)
  expect(metresBetween(start, laid[0]!)).toBeCloseTo(26)
  expect(trailNow({ mode: 'walk', treasures: laid, rules, fixes: [fix()], heading: 90, found: new Set(), at: noon, practice: true }).seen).toHaveLength(10)
})
