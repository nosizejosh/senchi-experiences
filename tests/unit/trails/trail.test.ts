import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cleanTrail, sameTrail, trailBlockers, type TrailDoc } from '../../../layers/trails/shared/utils/trail'
import { phoneRules, TRAIL_RULES } from '../../../layers/trails/shared/utils/trailRules'
import { guestPricePesewas } from '../../../layers/catalogue/shared/utils/pricing'
import { cleanPhotos } from '../../../layers/catalogue/shared/utils/photosCheck'

const file = JSON.parse(readFileSync(join(__dirname, '../../../seeds/test-stays.json'), 'utf8'))
const walk = file.walks[0]
const place = walk.product.place
const seeded = walk.product.trail as TrailDoc
const changed = (f: (t: TrailDoc) => void) => { const t = structuredClone(seeded); f(t); return t }
const errorOf = (t: unknown) => { const r = cleanTrail(t, 12); return 'error' in r ? r.error : null }

describe('the editor\'s check', () => {
  it('keeps a good trail exactly as written', () => expect(cleanTrail(seeded, 12)).toEqual({ trail: seeded }))
  it('takes an unfinished draft, which publishing then refuses', () => {
    const r = cleanTrail({ mode: 'walk', title: '', intro: '', treasures: [] }, 12)
    expect('trail' in r).toBe(true)
    expect(trailBlockers((r as { trail: TrailDoc }).trail, place)).toEqual(['Give the trail a title', 'Write an introduction of at least 20 characters', 'Add at least one treasure'])
  })
  it.each([
    ['not a trail', null, 'Choose a walk or a boat trip'],
    ['a kind from Object\'s own names', changed((t) => { t.treasures[0]!.kind = 'toString' as never }), 'Treasure 1: choose what it is'],
    ['closing before it opens', changed((t) => { Object.assign(t.treasures[0]!, { opens: '15:00', closes: '12:00' }) }), 'Treasure 1: it must close after it opens, the same day'],
    ['a time that isn\'t one', changed((t) => { Object.assign(t.treasures[0]!, { opens: '09:00', closes: '25:00' }) }), 'Treasure 1: it must close after it opens, the same day'],
    ['a photo with no words', changed((t) => { t.treasures[1]!.photo = { src: 'https://example.com/a.jpg', alt: '' } }), 'Treasure 2: say what the photo shows (3 to 200 characters)'],
    ['a recording that isn\'t one', changed((t) => { t.treasures[1]!.audio = 'https://example.com/page' }), 'Treasure 2: the recording must be an https:// link ending .mp3, .m4a or .ogg'],
    ['no place', changed((t) => { t.treasures[1]!.lat = Number.NaN }), 'Treasure 2: put it on the map (latitude, longitude)']
  ])('refuses %s', (_n, t, words) => expect(errorOf(t)).toBe(words))
  it('knows the same trail with its keys in another order (as the database gives them back)', () => {
    const turned = JSON.parse(JSON.stringify(seeded), (_k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v)
    expect(JSON.stringify(turned)).not.toBe(JSON.stringify(seeded))
    expect(sameTrail(turned, seeded)).toBe(true)
    expect(sameTrail(changed((t) => { t.treasures.reverse() }), seeded)).toBe(false)
    expect(sameTrail(seeded, null)).toBe(false)
  })
})

describe('what stops publishing', () => {
  it('nothing, for the seeded trail', () => expect(trailBlockers(seeded, place)).toEqual([]))
  it('a slipped number: 6.42 for 6.24 is 20 km off', () => {
    expect(trailBlockers(changed((t) => { t.treasures[0]!.lat = 6.42 }), place)).toEqual(['The first lookout is 20 km from the meeting place: check its numbers'])
  })
  it('a product with no place', () => expect(trailBlockers(seeded, null)).toEqual(['Set where the product happens (its latitude and longitude) first']))
})

describe('its settings (D267)', () => {
  it('can move how near water and how fast, but never switch either guard off', () => {
    const f = Object.fromEntries(TRAIL_RULES.fields.map(x => [x.key, x])) as Record<string, { min: number, max: number }>
    expect(f.waterMetres!.min).toBeGreaterThanOrEqual(20)
    expect(f.walkKmh!.max).toBeLessThanOrEqual(4)
    expect(f.clipSeconds!.max).toBeLessThanOrEqual(30)
  })
  it('gives the phone only what it follows', () => expect(phoneRules(TRAIL_RULES.defaults, 'walk')).toEqual({ found: 25, see: 400, water: 30, walkKmh: 2, clipSeconds: 20 }))
  it('opens from much further off on a boat, which passes its landmarks', () => expect(phoneRules(TRAIL_RULES.defaults, 'boat')).toMatchObject({ found: 300, see: 600 }))
})

describe('the seeded test walk', () => {
  it('is plainly a test, priced by the engine, with photos the back office takes', () => {
    expect(walk.name.startsWith('Test guide: ')).toBe(true)
    expect(walk.product.slug.startsWith('test-')).toBe(true)
    expect(walk.product.description).toMatch(/Test data\.$/)
    for (const t of seeded.treasures) expect(t.story, t.name).toMatch(/^Test (story|history|viewpoint|offer)/)
    expect(walk.product.guestPricePesewas).toBe(guestPricePesewas({ rateBasis: 'net_rate', netRatePesewas: walk.product.netRatePesewas, publicPricePesewas: null, markupPercent: walk.product.markupPercent } as never))
    expect('photos' in cleanPhotos(walk.product.photos)).toBe(true)
  })
  it('has ten treasures: one by the water, one with hours, three with photos', () => {
    expect(seeded.treasures).toHaveLength(10)
    expect(seeded.treasures.filter(t => t.byWater)).toHaveLength(1)
    expect(seeded.treasures.filter(t => t.opens)).toHaveLength(1)
    expect(seeded.treasures.filter(t => t.photo)).toHaveLength(3)
  })
})
