import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkPack, clashes, emptyPack, noticeWords, packGateWords, PACK_BASES, PACK_FIELDS, PACK_KINDS, PACK_MODES, packDayWords, packItems, papersNeeded, parseCedis, sameAnswer, type PackView } from '../../../layers/field/shared/utils/packs'
import { PACK_RULES } from '../../../layers/field/shared/utils/packRules'
import { fieldPhotoKey } from '../../../layers/files/shared/utils/fieldPhoto'

/** A prospect's pack (#1103, D444): what it needs, and that it only asks for what the catalogue can sell */
const root = join(__dirname, '../../..')
const rules = PACK_RULES.defaults
const full: PackView = { kind: 'experience', bookingMode: 'on_request', outing: 'neither', rates: [{ label: 'Adult', pesewas: 15050, basis: 'per_person' }], included: ['A guide'], days: [1, 5], places: 8, noticeHours: 24, meeting: { lat: 6.2, lng: 0.1 }, meetingNote: null, status: 'draft', submittedAt: null }
const shots = (n: number) => Array.from({ length: n }, () => ({ kind: 'photo' as const }))
const missing = (p: PackView, photos: Parameters<typeof packItems>[1], r = rules) => packItems(p, photos, r).filter(i => i.needed && !i.done).map(i => i.key)

describe('what the catalogue can sell today', () => {
  const schema = readFileSync(join(root, 'server/database/schema/catalogue.ts'), 'utf8')
  /** The values a check allows on a product's column, read from the schema itself */
  const allowed = (check: string) => [...new RegExp(`check\\('${check}', sql\`[^\`]*?in \\(([^)]*)\\)`).exec(schema)![1]!.matchAll(/'([a-z_]+)'/g)].map(m => m[1]!).sort()
  it('a pack\'s kinds are a product\'s, and what we can\'t sell yet', () => {
    expect(Object.keys(PACK_KINDS).filter(k => k !== 'other').sort()).toEqual(allowed('product_kind_check'))
  })
  it('its booking modes and what a price is per are a product\'s', () => {
    expect(Object.keys(PACK_MODES).sort()).toEqual(allowed('product_booking_mode_check'))
    expect(Object.keys(PACK_BASES).sort()).toEqual(allowed('product_price_basis_check'))
  })
})

describe('their gate (#1307)', () => {
  const gate = { landmark: ' Total  station ', place: 'after' as const, side: 'left' as const, from: 'Accra', to: 'Akosombo', landmarkPin: { lat: 6.2, lng: 0.1 }, landmarkWithin: 6.4, within: 5, on: '2027-01-02', spot: { x: 40, y: 60 } }
  it('is kept with both pins, tidied', () => {
    const r = checkPack({ gate })
    expect(r).toEqual({ fields: { gate: { ...gate, landmark: 'Total station', landmarkWithin: 6 } } })
    expect(packGateWords({ gate: { ...gate, landmark: 'Total station' }, meeting: { lat: 6.20072, lng: 0.1 } })).toBe('80 m after the Total station, on your left from Accra')
  })
  it('a skipped landmark pin, a spot outside the photo and a day that isn\'t one are left out', () => {
    expect(checkPack({ gate: { ...gate, landmarkPin: null, spot: { x: 140, y: 1 }, on: 'today' } })).toMatchObject({ fields: { gate: { landmarkPin: null, landmarkWithin: null, spot: null, on: null } } })
    expect(checkPack({ gate: null })).toEqual({ fields: { gate: null } })
    expect(checkPack({ gate: { ...gate, landmark: 'Call 024 123 4567' } })).toHaveProperty('problem')
  })
})

describe('what a pack needs', () => {
  it('everything, on an empty one', () => {
    expect(missing(emptyPack(), [])).toEqual(['sell', 'rates', 'included', 'days', 'notice', 'meeting', 'photos'])
  })
  it('nothing, once it is all there', () => {
    expect(missing(full, shots(3))).toEqual([])
    expect(missing(full, shots(2))).toEqual(['photos'])
  })
  it('the papers for water and tours, whatever else there is, and never on their own', () => {
    expect(missing({ ...full, outing: 'water' }, shots(3))).toEqual(['licence', 'insurance'])
    expect(missing({ ...full, outing: 'tour' }, [...shots(3), { kind: 'licence' }])).toEqual(['insurance'])
    expect(papersNeeded('neither', { papers: 'always' })).toBe(true)
    expect(papersNeeded('water', { papers: 'never' })).toBe(false)
    expect(emptyPack('water').outing).toBe('water')
  })
  it('what we can\'t sell yet is never ready, nor is half an answer', () => {
    expect(missing({ ...full, kind: 'other' }, shots(3))).toEqual(['sell'])
    expect(missing({ ...full, outing: null }, shots(3))).toEqual(['sell'])
    expect(missing({ ...full, places: null }, shots(3))).toEqual(['days'])
    expect(missing({ ...full, noticeHours: 0 }, shots(3))).toEqual([])
  })
  it('each part is a setting', () => {
    expect(missing({ ...full, rates: [], included: [] }, [], { ...rules, rates: 'no', included: 'no', fewestPhotos: 0 })).toEqual([])
    expect(PACK_RULES.cross!({ ...rules, fewestPhotos: 7 })).toMatch(/can't be more/)
    expect(PACK_RULES.cross!(rules)).toBeNull()
  })
  it('has no answer for how to pay them', () => {
    expect(PACK_FIELDS.filter(f => /pay|bank|momo|account/i.test(f))).toEqual([])
    expect(checkPack({ payout: '0244' } as never)).toEqual({ fields: {} })
  })
})

describe('the answers', () => {
  it('are kept tidy', () => {
    expect(checkPack({ days: [5, 1, 5], included: [' A  guide ', '', 'Water'], meetingNote: '  ' })).toEqual({ fields: { days: [1, 5], included: ['A guide', 'Water'], meetingNote: null } })
  })
  it('are refused when they can\'t be kept', () => {
    for (const bad of [{ kind: 'boat' }, { kind: 'toString' }, { rates: [{ label: '', pesewas: 100, basis: 'group' }] }, { rates: [{ label: 'A', pesewas: 1.5, basis: 'group' }] }, { rates: [{ label: 'A', pesewas: 0, basis: 'group' }] }, { rates: [{ label: 'A', pesewas: 5, basis: 'hour' }] }, { days: [7] }, { places: 0 }, { noticeHours: 1441 }, { meeting: { lat: 91, lng: 0 } }]) {
      expect(checkPack(bad), JSON.stringify(bad)).toHaveProperty('problem')
    }
  })
  it('a price as people write it, in whole pesewas', () => {
    expect(['150', '150.5', '1,200', 'GH₵ 1,250.55', '19.99'].map(parseCedis)).toEqual([15000, 15050, 120000, 125055, 1999])
    expect(['', '150.505', '15O', '1,20', '-5', '1.200.00'].map(parseCedis)).toEqual([null, null, null, null, null, null])
  })
  it('read as words', () => {
    expect([0, 1, 3, 24, 48].map(noticeWords)).toEqual(['Same day', '1 hour', '3 hours', '1 day', '2 days'])
    expect(packDayWords([0, 6])).toBe('Sat, Sun')
    expect(packDayWords([0, 1, 2, 3, 4, 5, 6])).toBe('Every day')
  })
})

describe('an answer changed somewhere else', () => {
  it('clashes only when it is neither what was seen nor what is said', () => {
    expect(clashes({ places: 6, days: [1] }, { places: 10, days: [1, 2] }, { places: 8, days: [1] })).toEqual(['places'])
    expect(clashes({ places: 10 }, { places: 10 }, { places: 8 })).toEqual([])
    expect(clashes({ meeting: { lat: 1, lng: 2 } }, { meeting: null }, { meeting: { lng: 2, lat: 1 } })).toEqual([])
    expect(clashes({ note: null }, { note: 'x' }, {})).toEqual([])
  })
  it('compares what they say', () => {
    expect(sameAnswer([{ a: 1 }], [{ a: 1 }])).toBe(true)
    expect(sameAnswer([], null)).toBe(false)
    expect(sameAnswer(undefined, null)).toBe(true)
    expect(sameAnswer([1, 2], [2, 1])).toBe(false)
  })
})

it('a photo\'s place in the store is made of three ids and nothing else', () => {
  const id = '01a220b2-f1ce-7794-943f-f883b35f63a1'
  expect(fieldPhotoKey(id, id, id)).toBe(`org/${id}/scout/${id}/${id}.webp`)
  expect(fieldPhotoKey(id, '../../x', id)).toBeNull()
})
