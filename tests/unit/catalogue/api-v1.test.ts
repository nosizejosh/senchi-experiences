/**
 * The public read API, v1 (#118, D55): each response is built from a list of
 * fields, so private ones (net rates, markups, draft flags, contacts) never
 * leave the server even when the record carries them; every path in the
 * OpenAPI description has a route file; and the description is well formed.
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openApiSpec, v1AvailabilityDay, v1Experience, v1ExperienceDetail, v1Partner, v1ThemeDetail, v1ThemeSummary, V1_PATHS } from '../../../layers/catalogue/shared/utils/apiV1'

const origin = 'https://example.test/'
const PRIVATE = ['netRatePesewas', 'markupPercent', 'markup', 'draft', 'id', 'organizationId', 'supplierOrganizationId', 'contactPhone', 'contactEmail', 'email', 'phone', 'estimateNote', 'showPlaces', 'needsLicence', 'licenceOnFile', 'policyPresetSlug', 'testedOn']

/** Every key anywhere in a value */
function keysOf(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach(x => keysOf(x, out))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysOf(x, out) }
  return out
}
const expectNoPrivate = (v: unknown) => {
  const keys = keysOf(v)
  for (const k of PRIVATE) expect(keys.has(k), `leaked ${k}`).toBe(false)
}

const product = {
  slug: 'dodi-island-cruise', name: 'Dodi Island cruise', kind: 'experience', description: 'Boat and lunch',
  partnerName: 'Dodi World', partnerSlug: 'dodi-world', guestPricePesewas: 41100, priceBasis: 'per_person',
  durationMinutes: 150, minGuests: 1, maxGuests: 40, minNights: 1, noticeHours: 24, bookingMode: 'instant',
  included: ['Lunch'], excluded: [], photos: [{ src: '/p.jpg', alt: 'The boat', credit: 'Dodi', exif: 'x' }], meetingPoint: 'Dodi jetty',
  // What the database row also has; none of it may come out
  netRatePesewas: 30000, markupPercent: 25, draft: false, status: 'published', id: 'uuid', supplierOrganizationId: 'org', contactPhone: '+233…', showPlaces: true, needsLicence: true, licenceOnFile: true, testedOn: '2026-10-02'
}

describe('v1 mappers', () => {
  it('an experience carries guest fields only, in GHS, at its one address', () => {
    const e = v1Experience(product as never, origin)
    expectNoPrivate(e)
    expect('status' in e).toBe(false)
    expect(e).toMatchObject({ slug: 'dodi-island-cruise', guestPricePesewas: 41100, currency: 'GHS', url: 'https://example.test/experiences/dodi-island-cruise', partner: { slug: 'dodi-world', url: 'https://example.test/partners/dodi-world' } })
    expect(e.photos[0]).toEqual({ src: '/p.jpg', alt: 'The boat', credit: 'Dodi' })
    expect('minNights' in e).toBe(false)
  })

  it('a stay says its fewest nights and keeps the canonical address', () => {
    const e = v1Experience({ ...product, kind: 'stay_night', priceBasis: 'night', minNights: 2 } as never, origin)
    expect(e.minNights).toBe(2)
    expect(e.url).toBe('https://example.test/experiences/dodi-island-cruise')
  })

  it('the detail keeps schedule and trust field by field', () => {
    const d = v1ExperienceDetail({
      ...product,
      schedule: { rules: [{ daysOfWeek: [6], startTimes: ['10:00'], from: '2026-11-01', until: null, places: 12, capacityPerSlot: 12 }], closedDates: ['2026-12-25'], changedDates: [] },
      trust: { triedIn: '2026-10', licence: 'valid', licenceUntil: '2027-06-30', insuranceUntil: null, licenceNumber: 'GTA-123' }
    } as never, origin)
    expectNoPrivate(d)
    expect(keysOf(d).has('licenceNumber')).toBe(false)
    expect(keysOf(d).has('capacityPerSlot')).toBe(false)
    expect(d.trust).toEqual({ triedIn: '2026-10', licence: 'valid', licenceUntil: '2027-06-30', insuranceUntil: null })
    expect(d.schedule?.rules[0]).toEqual({ daysOfWeek: [6], startTimes: ['10:00'], from: '2026-11-01', until: null, places: 12 })
  })

  it('an occasion names its status in plain words and drops the theme internals', () => {
    expect(v1ThemeSummary({ slug: 'honeymoon', name: 'Honeymoon', status: 'interest', tagline: null, summary: null }, origin).status).toBe('coming_soon')
    const t = v1ThemeDetail({
      slug: 'lake-day-out', name: 'Lake day-out', status: 'bookable', bookingMode: 'instant', policyPresetSlug: 'standard',
      groupSize: { min: 2, max: 30 },
      policy: { name: 'Standard', depositPercent: 30, wording: { payment: 'Pay in full when you book.', cancellation: 'Cancel 14 days before for a full refund.', weather: 'Moved if the lake is rough', internal: 'x' } },
      bundle: [
        { product: 'dodi-island-cruise', label: 'Cruise', booking: 'instant', kind: 'experience', partnerName: 'Dodi World', partnerSlug: 'dodi-world', guestPricePesewas: 41100, priceBasis: 'per_person', durationMinutes: 150, photo: null, netRatePesewas: 30000 },
        { product: 'launch-driver', label: 'Transport', booking: 'on_request', kind: 'transfer', partnerName: null, partnerSlug: null, guestPricePesewas: null, priceBasis: null, durationMinutes: null, photo: null }
      ],
      content: { tagline: 'A day on the Volta.', summary: 'Pick-up, cruise and lunch.', faqs: [{ q: 'Lunch?', a: 'Yes.' }, { q: 'Broken' }], tokens: {} },
      addOns: [], upsell: null
    } as never, origin)
    expectNoPrivate(t)
    expect(keysOf(t).has('internal')).toBe(false)
    expect(t.policy).toEqual({ name: 'Standard', depositPercent: 30, payment: 'Pay in full when you book.', cancellation: 'Cancel 14 days before for a full refund.', exception: null, weather: 'Moved if the lake is rough' })
    expect(t.stops.map(s => [s.product, s.published, s.url])).toEqual([
      ['dodi-island-cruise', true, 'https://example.test/experiences/dodi-island-cruise'],
      ['launch-driver', false, null]
    ])
    expect(t.faqs).toEqual([{ question: 'Lunch?', answer: 'Yes.' }])
    expect(t.planUrl).toBe('https://example.test/plan/lake-day-out')
    expect(t.url).toBe('https://example.test/lake-day-out')
  })

  it('a partner is a name, a type and an address', () => {
    const p = v1Partner({ slug: 'dodi-world', name: 'Dodi World', partnerType: 'cruise', contactPhone: '+233…' } as never, origin)
    expect(p).toEqual({ slug: 'dodi-world', name: 'Dodi World', type: 'cruise', url: 'https://example.test/partners/dodi-world' })
  })

  it('an availability day keeps the engine line without its label or unit price', () => {
    const d = v1AvailabilityDay({ product: 'x', label: 'X', day: 0, date: '2027-03-06', availability: 'too_short', startTimes: [], amountPesewas: null, units: null, unitLabel: 'night', unitPricePesewas: 50000, note: 'Needs 2 nights from a Saturday', minNights: 2 } as never)
    expect(d).toEqual({ date: '2027-03-06', availability: 'too_short', startTimes: [], amountPesewas: null, units: null, unitLabel: 'night', note: 'Needs 2 nights from a Saturday', minNights: 2 })
  })
})

describe('OpenAPI description', () => {
  const spec = openApiSpec(origin)
  it('is OpenAPI 3.1 with the API under /api/v1 on the site', () => {
    expect(spec.openapi).toBe('3.1.0')
    expect(spec.servers).toEqual([{ url: 'https://example.test/api/v1' }])
    expect(Object.keys(spec.paths).sort()).toEqual([...V1_PATHS].sort())
  })

  it('every $ref points at something defined', () => {
    const refs = new Set<string>()
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
        if (k === '$ref') refs.add(x as string)
        else walk(x)
      }
    }
    walk(spec)
    for (const r of refs) {
      const [, , group, name] = r.split('/')
      expect((spec.components as Record<string, Record<string, unknown>>)[group!]?.[name!], r).toBeDefined()
    }
  })

  it('every operation has a unique id and says what 429 means', () => {
    const ops = Object.values(spec.paths).map(p => (p as { get: { operationId: string, responses: Record<string, unknown> } }).get)
    expect(new Set(ops.map(o => o.operationId)).size).toBe(ops.length)
    for (const o of ops) expect(o.responses[429]).toBeDefined()
  })

  it('every path has a route file', () => {
    const root = resolve(__dirname, '../../../layers/catalogue/server/api/v1')
    for (const p of V1_PATHS) {
      const file = p.replace('{slug}', '[slug]')
      const options = [`${root}${file}.get.ts`, `${root}${file}/index.get.ts`]
      expect(options.some(f => existsSync(f)), `${p} has no route`).toBe(true)
    }
    expect(existsSync(`${root}/openapi.json.get.ts`)).toBe(true)
  })
})
