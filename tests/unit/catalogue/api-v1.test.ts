/**
 * The public read API, v1 (#118, D55): each response is built from a list of
 * fields, so private ones (net rates, markups, draft flags, contacts) never
 * leave the server even when the record carries them; every path in the
 * OpenAPI description has a route file; and the description is well formed.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openApiSpec, v1AvailabilityDay, v1Booking, v1Experience, v1ExperienceDetail, v1Partner, v1Quote, v1ThemeDetail, v1ThemeSummary, v1Trip, V1_PATHS } from '../../../layers/catalogue/shared/utils/apiV1'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

const origin = 'https://example.test/'
const PRIVATE = ['contactName', 'agentName', 'createdVia', 'hostSlug', 'payments', 'reference', 'netRatePesewas', 'markupPercent', 'markup', 'draft', 'id', 'organizationId', 'supplierOrganizationId', 'contactPhone', 'contactEmail', 'email', 'phone', 'estimateNote', 'showPlaces', 'needsLicence', 'licenceOnFile', 'policyPresetSlug', 'testedOn']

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
    expect(e.photos[0]).toEqual({ src: 'https://example.test/p.jpg', alt: 'The boat', credit: 'Dodi' })
    expect('minNights' in e).toBe(false)
  })

  it('an experience gives its place as lat and lng, or null when it has none (#540)', () => {
    expect(v1Experience({ ...product, lat: 6.2959, lng: 0.051 } as never, origin).place).toEqual({ lat: 6.2959, lng: 0.051 })
    expect(v1Experience(product as never, origin).place).toBeNull()
    expect(v1Experience({ ...product, lat: 6.2959, lng: null } as never, origin).place).toBeNull()
    expect('lat' in v1Experience({ ...product, lat: 6.2959, lng: 0.051 } as never, origin)).toBe(false)
  })

  it('gives its gate\'s link, pin and photo, and nothing of who pinned it, its versions or how sure they were (#1359, D484)', () => {
    const view = { name: 'Dodi World', landmark: 'Total station', place: 'after', side: 'left', from: 'Accra', to: 'Akosombo', look: 'Blue gate. Hoot twice', pin: { lat: 6.20361, lng: 0.08912, within: 6 }, metres: 80, ends: [], photo: { small: '/api/gates/photo/p1/750.webp', large: '/api/gates/photo/p1/1600.webp', spot: { x: 50, y: 55 } }, checkedOn: '2026-12-31', movedOn: null }
    const gate = { path: '/at/dodi-world/dodi-island-cruise', view, own: false, row: { id: 'uuid', organizationId: 'org', checkedBy: 'scout' } }
    const e = v1Experience({ ...product, gate } as never, origin)
    expect(e.gate).toEqual({
      url: 'https://example.test/at/dodi-world/dodi-island-cruise',
      pin: { lat: 6.20361, lng: 0.08912 },
      photo: { src: 'https://example.test/api/gates/photo/p1/1600.webp', alt: 'The gate. Blue gate. Hoot twice.' }
    })
    expectNoPrivate(e)
    expect(v1ExperienceDetail({ ...product, gate } as never, origin).gate).toEqual(e.gate)
    const bare = v1Experience({ ...product, gate: { ...gate, view: { ...view, photo: null, look: null } } } as never, origin)
    expect(bare.gate).toEqual({ url: 'https://example.test/at/dodi-world/dodi-island-cruise', pin: { lat: 6.20361, lng: 0.08912 }, photo: null })
    expect(v1Experience(product as never, origin).gate).toBeNull()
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
    // #136 adds the day tried and the checks in date; the #194 fields stay as they were (v1 is additive, D55)
    expect(d.trust).toEqual({ triedIn: '2026-10', licence: 'valid', licenceUntil: '2027-06-30', insuranceUntil: null, triedOn: null, checks: [] })
    expect(d.schedule?.rules[0]).toEqual({ daysOfWeek: [6], startTimes: ['10:00'], from: '2026-11-01', until: null, places: 12 })
  })

  it('the trust layer gives each check its text, day and issuer, never the record (#136)', () => {
    const d = v1ExperienceDetail({
      ...product,
      trust: { triedIn: '2026-10', triedOn: '2026-10-02', licence: 'valid', licenceUntil: '2027-06-30', insuranceUntil: null,
        checks: [{ kind: 'boat_registration', line: 'Boat registered with the Ghana Maritime Authority', badge: 'Registered boat', until: '2027-06-30', issuer: 'Ghana Maritime Authority', fileId: 'f', note: 'n' }] }
    } as never, origin)
    expect(d.trust?.checks).toEqual([{ kind: 'boat_registration', text: 'Boat registered with the Ghana Maritime Authority', until: '2027-06-30', issuer: 'Ghana Maritime Authority' }])
    expect(d.trust?.triedOn).toBe('2026-10-02')
    expect(keysOf(d).has('fileId')).toBe(false)
    expect(keysOf(d).has('note')).toBe(false)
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
    expect(p).toEqual({ slug: 'dodi-world', name: 'Dodi World', type: 'cruise', rating: null, url: 'https://example.test/partners/dodi-world' })
  })

  it('a trip is what its organiser\'s page shows, and nothing about who is going (#1066, D416)', () => {
    const t = { code: 'abcdefghjkmn', title: 'Class of 2004', theme: 'lake-day-out', occasion: 'Lake day-out', date: '2027-03-13', nights: null, stops: ['Guided gorge walk'], places: 8, left: 5, until: '2027-03-06', state: 'open', price: { perPersonPesewas: 23500, toConfirm: [], hostPrices: false, people: 8 }, organiser: { name: 'Kofi Test', slug: 'kofi-test', phone: '+233240000000' }, taken: 3, listed: true, tokens: {}, roster: [{ firstName: 'Efua' }], place: 'Dodi jetty' }
    expect(v1Trip(t as never, origin)).toEqual({
      title: 'Class of 2004', url: 'https://example.test/g/abcdefghjkmn', occasion: { slug: 'lake-day-out', name: 'Lake day-out', url: 'https://example.test/lake-day-out' }, date: '2027-03-13', nights: null, stops: ['Guided gorge walk'],
      organiser: { slug: 'kofi-test', name: 'Kofi Test', url: 'https://example.test/o/kofi-test' }, status: 'open', places: 8, placesLeft: 5, joinBy: '2027-03-06', perPersonPesewas: 23500, currency: 'GHS', stopsToPrice: 0, hostConfirms: false, priceComplete: true
    })
    const part = v1Trip({ ...t, state: 'full', left: 0, price: { ...t.price, toConfirm: ['Lunch'] } } as never, origin)
    expect([part.status, part.stopsToPrice, part.hostConfirms, part.priceComplete]).toEqual(['full', 1, false, false])
    const large = v1Trip({ ...t, price: { ...t.price, hostPrices: true } } as never, origin)
    expect([large.stopsToPrice, large.hostConfirms, large.priceComplete]).toEqual([0, true, false])
  })

  it('an availability day keeps the engine line without its label or unit price', () => {
    const d = v1AvailabilityDay({ product: 'x', label: 'X', day: 0, date: '2027-03-06', availability: 'too_short', startTimes: [], amountPesewas: null, units: null, unitLabel: 'night', unitPricePesewas: 50000, note: 'Needs 2 nights from a Saturday', minNights: 2 } as never)
    expect(d).toEqual({ date: '2027-03-06', availability: 'too_short', startTimes: [], amountPesewas: null, units: null, unitLabel: 'night', note: 'Needs 2 nights from a Saturday', minNights: 2 })
  })
})

describe('OpenAPI description', () => {
  const spec = openApiSpec(origin, BRAND)
  it('is OpenAPI 3.1 with the API under /api/v1 on the site', () => {
    expect(spec.openapi).toBe('3.1.0')
    expect(spec.servers).toEqual([{ url: 'https://example.test/api/v1' }])
    expect(Object.keys(spec.paths).sort()).toEqual([...V1_PATHS].sort())
  })

  it('describes a product\'s gate, field for field as it is sent, and says since when (#1359)', () => {
    const { gate } = spec.components.schemas.Experience.properties as unknown as { gate: { properties: Record<string, { properties?: object }>, description: string } }
    const sent = v1Experience({ ...product, gate: { path: '/at/a/b', view: { pin: { lat: 6, lng: 0 }, look: null, photo: { small: '/s', large: '/l', spot: null } } } } as never, origin).gate!
    expect(Object.keys(gate.properties)).toEqual(Object.keys(sent))
    expect(Object.keys(gate.properties.photo!.properties!)).toEqual(Object.keys(sent.photo!))
    expect(gate.description).toMatch(/Added in 1\.10\.0/)
    expect(spec.info.version).toBe('1.10.0')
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
    const ops = Object.values(spec.paths).flatMap(p => Object.values(p as Record<string, { operationId: string, responses: Record<string, unknown> }>))
    expect(new Set(ops.map(o => o.operationId)).size).toBe(ops.length)
    for (const o of ops) expect(o.responses[429]).toBeDefined()
  })

  it('every path has a route file', () => {
    const root = resolve(__dirname, '../../../layers/catalogue/server/api/v1')
    // The agent path (#119) lives with the bookings
    // and the trips with the organisers (#1066)
    // and the guide's places with the field tools (#1128)
    const roots = [resolve(__dirname, '../../../layers/field/server/api/v1'), root, resolve(__dirname, '../../../layers/booking/server/api/v1'), resolve(__dirname, '../../../layers/organisers/server/api/v1')]
    for (const p of V1_PATHS) {
      const file = p.replace('{slug}', '[slug]').replace('{code}', '[code]')
      for (const method of Object.keys((spec.paths as Record<string, object>)[p]!)) {
        const options = roots.flatMap(r => [`${r}${file}.${method}.ts`, `${r}${file}/index.${method}.ts`])
        expect(options.some(f => existsSync(f)), `${method} ${p} has no route`).toBe(true)
      }
    }
    expect(existsSync(`${root}/openapi.json.get.ts`)).toBe(true)
  })
})

describe('the agent path (#119, D85)', () => {
  const view = {
    code: 'SNCH-7KQ2MD', status: 'awaiting_payment', cancelReason: null, theme: 'lake-day-out', date: '2027-03-10', nights: null, guests: 2,
    totalPesewas: 82200, depositPesewas: 82200, balancePesewas: 0, balanceDueDate: null, holdExpiresAt: new Date('2027-02-01T10:15:00Z'), quoteValidUntil: null,
    termsAccepted: false, paidPesewas: 0, refundedPesewas: 0, createdVia: 'agent', agentName: 'Claude', hostSlug: 'senchi',
    contactName: 'Ama', contactPhone: '+233240000000', contactEmail: 'ama@example.test',
    policy: { name: 'Day trip', depositPercent: 100, refundTiers: [{ minDaysBefore: 14, refundPercent: 100 }], summary: null, slug: 'day-trip' },
    lines: [{ product: 'dodi-island-cruise', label: 'Dodi Island cruise', day: 0, date: '2027-03-10', startTime: '10:00', units: 2, unitLabel: 'guest', amountPesewas: 82200, status: 'held', refundTiers: null, partnerDueAt: null, asked: false }],
    payments: [{ reference: 'SNCH-7KQ2MD-1', amountPesewas: 82200, status: 'initialized' }]
  }

  it('a booking carries its amounts, terms and the page the person pays on, never contacts, payments or attribution', () => {
    const b = v1Booking(view as never, { page: 'page.abc', status: 'status.xyz' }, origin, { priceChanged: false })
    expectNoPrivate(b)
    expect(b.paymentUrl).toBe('https://example.test/booking/SNCH-7KQ2MD?token=page.abc')
    expect(b.statusUrl).toBe('https://example.test/api/v1/bookings/SNCH-7KQ2MD?token=status.xyz')
    expect(b.token).toBe('status.xyz')
    expect(b.priceChanged).toBe(false)
    // Read back later, the agent gets the status only: no page link, no page token
    const later = v1Booking(view as never, { status: 'status.xyz' }, origin)
    expect(later.paymentUrl).toBeNull()
    expect(JSON.stringify(later)).not.toContain('page.abc')
    expect('priceChanged' in later).toBe(false)
    expect(b.holdExpiresAt).toBe('2027-02-01T10:15:00.000Z')
    expect(b.termsAccepted).toBe(false)
    expect(b.lines[0]).toEqual({ product: 'dodi-island-cruise', label: 'Dodi Island cruise', day: 0, date: '2027-03-10', startTime: '10:00', units: 2, unitLabel: 'guest', amountPesewas: 82200, status: 'held', ownTerms: null })
    expect(v1Booking({ ...view, status: 'confirmed' } as never, { status: 't' }, origin).holdExpiresAt).toBeNull()
  })

  it('a quote carries each stop\'s own terms and whether the host prices it', () => {
    const q = v1Quote({
      theme: 'lake-day-out',
      quote: { date: '2027-03-10', guests: 2, nights: 0, lines: [{ product: 'dodi-island-cruise', label: 'Dodi Island cruise', day: 0, date: '2027-03-10', availability: 'open', startTimes: ['10:00'], units: 2, unitLabel: 'guest', unitPricePesewas: 41100, amountPesewas: 82200, note: null, minNights: null, netRatePesewas: 30000 } as never], totalPesewas: 82200, depositPesewas: 82200, balancePesewas: 0, balanceDueDate: null, bookable: true, markupPercent: 20 } as never,
      policy: { name: 'Day trip', depositPercent: 100, refundTiers: [{ minDaysBefore: 14, refundPercent: 100 }], wording: { cancellation: 'Cancel 14 or more days before for a full refund.' }, slug: 'day-trip', usesPartnerTerms: false } as never,
      ownTerms: [{ product: 'dodi-island-cruise', refundTiers: [{ minDaysBefore: 3, refundPercent: 50 }] }],
      needsQuote: false,
      quoteAboveGuests: 10
    }, origin)
    expectNoPrivate(q)
    expect(q.lines[0]!.ownTerms).toEqual([{ minDaysBefore: 3, refundPercent: 50 }])
    expect(q.policy?.cancellation).toBe('Cancel 14 or more days before for a full refund.')
    expect(q.planUrl).toBe('https://example.test/plan/lake-day-out')
  })
})

describe('ratings (#774, 1.7.0)', () => {
  it('gives the average and the number, never a guest\'s words, and null while too few have rated it', () => {
    const e = { slug: 'cruise', name: 'Cruise', partnerName: 'Dodi World', partnerSlug: 'dodi-world', guestPricePesewas: 1000, priceBasis: 'per_person', durationMinutes: 60, minGuests: 1, maxGuests: null, bookingMode: 'instant', included: [], excluded: [], photos: [] }
    expect(v1Experience({ ...e, rating: { average: 4.6, count: 5, words: ['Secret'] } } as never, 'https://x.test').rating).toEqual({ average: 4.6, count: 5 })
    expect(v1Experience(e as never, 'https://x.test').rating).toBeNull()
    expect(v1Partner({ slug: 'dodi-world', name: 'Dodi World', partnerType: 'cruise', rating: { average: 4.8, count: 45 } }, 'https://x.test').rating).toEqual({ average: 4.8, count: 45 })
  })
})

it('the smoke test expects as many paths as v1 serves: its number is written by hand (#1238)', () => {
  const said = [...readFileSync(resolve(__dirname, '../../../.github/workflows/smoke.yml'), 'utf8').matchAll(/\(\.paths \| length\) == (\d+)/g)].map(m => Number(m[1]))
  expect(said, 'the number in .github/workflows/smoke.yml').toEqual([V1_PATHS.length])
})
