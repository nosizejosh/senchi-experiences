/**
 * GEO and search (#27, #117): the sitemap, robots.txt, llms.txt and JSON-LD
 * are built from published records, escape what they print, and welcome
 * AI crawlers without opening the back office.
 */
import { describe, expect, it } from 'vitest'
import { AI_CRAWLERS, breadcrumbLd, experienceLd, guideAreaLd, guideLd, ldScript, llmsFullTxt, llmsTxt, organizationLd, partnerLd, robotsTxt, sitemapXml, themeLd, type GeoRecords, type GeoSite } from '../../../layers/catalogue/shared/utils/geo'

const site: GeoSite = { origin: 'https://example.test/', appName: 'Show Up And Go', bookingOpen: false, bookingOpensText: 'February 2027' }

const records: GeoRecords = {
  themes: [
    { slug: 'lake-day-out', name: 'Lake day-out', status: 'bookable', tagline: 'A day on the Volta.', summary: 'Pick-up, cruise and lunch.', faqs: [{ q: 'Is lunch included?', a: 'Yes, at the riverside.' }], updatedAt: '2026-11-20T10:00:00.000Z' },
    { slug: 'honeymoon', name: 'Honeymoon', status: 'interest', tagline: null, summary: null, faqs: [], updatedAt: '2026-11-21T10:00:00.000Z' }
  ],
  experiences: [
    { slug: 'dodi-island-cruise', name: 'Dodi Island cruise [2 h]', description: 'Boat & lunch <b>by the lake</b>', partnerName: 'Dodi World', partnerSlug: 'dodi-world', guestPricePesewas: 41100, priceBasis: 'per_person', durationMinutes: 150, minGuests: 1, maxGuests: 40, included: ['Life jackets', 'Lunch'], excluded: [], photos: [], meetingPoint: 'Dodi jetty', bookingMode: 'instant', updatedAt: '2026-11-29T08:00:00.000Z' }
  ],
  partners: [{ slug: 'dodi-world', name: 'Dodi World', partnerType: 'cruise', updatedAt: '2026-11-29T08:00:00.000Z' }]
}

describe('sitemap', () => {
  const x = sitemapXml(site, records)
  it('lists home, every theme, experience and partner with absolute URLs', () => {
    for (const path of ['/', '/lake-day-out', '/honeymoon', '/experiences/dodi-island-cruise', '/partners/dodi-world']) {
      expect(x).toContain(`<loc>https://example.test${path}</loc>`)
    }
    expect(x).toContain('<lastmod>2026-11-29</lastmod>')
  })
  it('lists the organisers whose page is open, escaped, and says nothing with none (#1066)', () => {
    const open = [{ slug: 'kofi-test', name: 'Kofi [Test]', line: 'Old students\nand their families.', updatedAt: '2026-12-28T08:00:00.000Z' }]
    expect(sitemapXml(site, records, [], open)).toContain('<loc>https://example.test/o/kofi-test</loc><lastmod>2026-12-28</lastmod>')
    for (const make of [llmsTxt, llmsFullTxt]) {
      expect(make(site, records, [], open)).toContain('- [Kofi Test](https://example.test/o/kofi-test): Old students and their families.')
      expect(make(site, records)).not.toContain('Group trips to join')
    }
    expect(x).not.toContain('/o/')
  })
  it('the guide\'s areas and places, whether or not they can be booked, and nothing while it is off (#1128)', () => {
    const at = '2027-01-01T08:00:00.000Z'
    const guide = { areas: [{ slug: 'senchi', name: 'Senchi', places: 2, bookable: 1, updatedAt: at }], places: [{ slug: 'night-fishing', title: 'Night fishing', lead: 'On the Volta after dark.', town: 'Senchi', area: 'Senchi', bookable: false, updatedAt: at }, { slug: 'dawn-canoe', title: 'Dawn canoe', lead: 'At first light.', town: null, area: 'Senchi area', bookable: true, updatedAt: at }] }
    const s = sitemapXml(site, records, [], [], guide)
    for (const p of ['/guide/in/senchi', '/guide/night-fishing', '/guide/dawn-canoe']) expect(s).toContain(`<loc>https://example.test${p}</loc><lastmod>2027-01-01</lastmod>`)
    for (const make of [llmsTxt, llmsFullTxt]) {
      expect(make(site, records, [], [], guide)).toContain('- [Night fishing](https://example.test/guide/night-fishing): On the Volta after dark. Near Senchi. Can\'t be booked yet.')
      expect(make(site, records, [], [], guide)).toContain('Senchi area. Can be booked.')
      expect(make(site, records)).not.toContain('The guide')
    }
    expect(x).not.toContain('/guide')
  })
  it('a place\'s JSON-LD has no point on a map and no offer; one on sale names its own page (#1128, D515)', () => {
    const p = { slug: 'night-fishing', title: 'Night fishing', lead: 'After dark.', story: 'Boats.', town: 'Senchi', area: { slug: 'senchi', name: 'Senchi' } }
    const [trip, crumbs] = guideLd(site, { ...p, book: null })
    expect(trip).toMatchObject({ '@type': 'TouristTrip', 'name': 'Night fishing', 'itinerary': { name: 'Near Senchi' } })
    expect(JSON.stringify(trip)).not.toMatch(/geo|offers|latitude|telephone|subjectOf/)
    expect(JSON.stringify(crumbs)).toContain('/guide/in/senchi')
    expect(guideLd(site, { ...p, book: 'volta-night' })[0]).toMatchObject({ subjectOf: { url: 'https://example.test/experiences/volta-night' } })
    expect(guideAreaLd(site, { slug: 'senchi', name: 'Senchi', places: [] }, 'x').map(n => n['@type'])).toEqual(['BreadcrumbList'])
  })
  it('never lists the back office or sign-in', () => {
    expect(x).not.toMatch(/admin|signin|api/)
  })
  it('escapes XML', () => {
    const odd = sitemapXml({ origin: 'https://a.test/?x=1&y=2' }, { themes: [], experiences: [], partners: [] })
    expect(odd).toContain('&amp;')
    expect(odd).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/)
  })
})

describe('robots.txt', () => {
  const r = robotsTxt(site)
  it('names every AI crawler and points at the sitemap', () => {
    for (const bot of AI_CRAWLERS) expect(r).toContain(`User-agent: ${bot}`)
    expect(r).toContain('Sitemap: https://example.test/sitemap.xml')
  })
  it('keeps the back office, checkout, bookings and API closed for every group', () => {
    const groups = r.split('\n\n').filter(g => g.includes('User-agent'))
    expect(groups.length).toBe(2)
    for (const g of groups) for (const p of ['/admin', '/checkout', '/booking', '/api/']) expect(g).toContain(`Disallow: ${p}`)
  })
})

describe('llms.txt', () => {
  const t = llmsTxt(site, records)
  it('starts with the name and an answer-first summary', () => {
    expect(t.startsWith('# Show Up And Go\n\n> ')).toBe(true)
    expect(t).toContain('Online booking opens in February 2027')
  })
  it('links each record and gives the price with its basis', () => {
    expect(t).toContain('- [Lake day-out](https://example.test/lake-day-out): A day on the Volta.')
    expect(t).toContain('Honeymoon](https://example.test/honeymoon): Coming soon')
    expect(t).toContain('- [Dodi Island cruise 2 h](https://example.test/experiences/dodi-island-cruise): run by Dodi World, GH₵411 a person, 2 h 30 min')
    expect(t).toContain('https://example.test/llms-full.txt')
  })
  it('lists the /near pages and puts them in the sitemap only once something has a place (#131)', () => {
    expect(t).not.toContain('/near/')
    expect(sitemapXml(site, records)).not.toContain('/near/')
    const placed = { ...records, experiences: records.experiences.map((e, i) => i === 0 ? { ...e, lat: 6.2546, lng: 0.0839 } : e) }
    expect(llmsTxt(site, placed)).toContain('- [Near Accra](https://example.test/near/accra): what\'s on, in bands by road time from Accra (an estimate)')
    expect(sitemapXml(site, placed)).toContain('<loc>https://example.test/near/kotoka-airport</loc>')
  })
  it('says guests can book once booking is open', () => {
    expect(llmsTxt({ ...site, bookingOpen: true }, records)).toContain('Guests plan and pay on the site')
  })
  it('the full version carries FAQs and details', () => {
    const f = llmsFullTxt(site, records)
    expect(f).toContain('**Is lunch included?**\nYes, at the riverside.')
    expect(f).toContain('Price: GH₵411 a person, fees included')
    expect(f).toContain('Included: Life jackets; Lunch')
    expect(f).toContain('Meeting point: Dodi jetty')
  })
  it('each product carries its page\'s Questions, from its own facts (#391, D96)', () => {
    const stay = { slug: 'senchi-f2', name: 'F2, a flat for two', kind: 'stay_night', description: null, partnerName: 'Senchi Retreat', partnerSlug: 'senchi', guestPricePesewas: 70400, priceBasis: 'night', durationMinutes: null, minGuests: 1, maxGuests: 2, minNights: 2, included: ['Breakfast'], excluded: ['Transfers'], photos: [], meetingPoint: null, bookingMode: 'on_request', updatedAt: '2026-11-29T08:00:00.000Z', ownTerms: [{ minDaysBefore: 3, refundPercent: 50 }, { minDaysBefore: 0, refundPercent: 0 }], schedule: { rules: [], closedDates: [] } }
    const cruise = { ...records.experiences[0]!, schedule: { rules: [{ daysOfWeek: [6], startTimes: ['10:00'], from: '2026-01-01', until: null }], closedDates: [] } }
    const f = llmsFullTxt({ ...site, sellerName: '82Brands' }, { ...records, experiences: [cruise, stay] })
    const cruisePart = f.slice(f.indexOf('### Dodi Island cruise'), f.indexOf('### F2'))
    const stayPart = f.slice(f.indexOf('### F2'))
    expect(cruisePart).toContain('#### Questions\n\n**How much is it?**\nGH₵411 a person.')
    expect(cruisePart).toContain('**When does it run?**\nSaturdays at 10:00.')
    expect(cruisePart).toContain('**How long does it take?**\nAbout 2 hours 30 minutes.')
    expect(cruisePart).toContain('**Where do we meet?**\nDodi jetty.')
    expect(cruisePart).toContain('**Who runs it?**\nDodi World runs it. It\'s sold by 82Brands.')
    expect(cruisePart).toContain('Your occasion\'s terms may differ')
    expect(stayPart).toContain('**How many people does it sleep?**\nUp to 2 people.')
    expect(stayPart).toContain('**How many nights do we need to stay?**\nAt least 2 nights.')
    expect(stayPart).toContain('**What isn\'t included?**\nTransfers.')
    expect(stayPart).toContain('**Is it confirmed straight away?**\nNo: Senchi Retreat confirms it after you pay.')
    expect(stayPart).not.toContain('Your occasion\'s terms may differ')
    expect(stayPart).not.toContain('How long does it take?')
  })
  it('answers keep the page\'s words, brackets included', () => {
    const cruise = { ...records.experiences[0]!, included: ['Life jackets [all sizes]'] }
    const f = llmsFullTxt({ ...site, sellerName: '82Brands' }, { ...records, experiences: [cruise] })
    expect(f).toContain('**What\'s included?**\nLife jackets [all sizes].')
  })
})

describe('JSON-LD', () => {
  it('describes the agency under 82Brands', () => {
    const g = organizationLd(site)
    expect(g.map(n => n['@type'])).toEqual(['Organization', 'TravelAgency', 'WebSite'])
    expect(g[1]!.url).toBe('https://example.test/')
  })
  it('makes a trip and its FAQ for a theme', () => {
    const g = themeLd(site, records.themes[0]!)
    expect(g.map(n => n['@type'])).toEqual(['TouristTrip', 'FAQPage', 'BreadcrumbList'])
    // No FAQs: the trip and where it sits
    expect(themeLd(site, records.themes[1]!).map(n => n['@type'])).toEqual(['TouristTrip', 'BreadcrumbList'])
  })
  it('gives an experience an offer only when it has a guest price', () => {
    const [n] = experienceLd(site, records.experiences[0]!)
    expect(n!.offers).toMatchObject({ priceCurrency: 'GHS', price: '411.00', availability: 'https://schema.org/PreOrder' })
    expect(n!.timeRequired).toBe('PT2H30M')
    const [unpriced] = experienceLd(site, { ...records.experiences[0]!, guestPricePesewas: null })
    expect(unpriced!.offers).toBeUndefined()
  })
  it('lists a partner with what it offers', () => {
    const [n] = partnerLd(site, { slug: 'dodi-world', name: 'Dodi World', products: [{ slug: 'dodi-island-cruise', name: 'Cruise' }] })
    expect(n!['@type']).toBe('LocalBusiness')
    expect(JSON.stringify(n)).toContain('/experiences/dodi-island-cruise')
  })
  it('escapes < so page text can never close the script tag', () => {
    const [s] = ldScript(experienceLd(site, records.experiences[0]!))
    expect(s!.type).toBe('application/ld+json')
    expect(s!.innerHTML).not.toContain('<')
    expect(JSON.parse(s!.innerHTML)['@graph'][0].description).toBe('Boat & lunch <b>by the lake</b>')
  })
  it('adds nothing for an empty graph', () => {
    expect(ldScript([])).toEqual([])
  })
})

describe('structured data for search (#50, D96)', () => {
  it('gives the agency a logo and an address, and no phone until the business line (#189)', () => {
    const agency = organizationLd(site)[1]!
    expect(agency).toMatchObject({ logo: 'https://example.test/icons/icon-512.png', address: { addressLocality: 'Accra', addressCountry: 'GH' } })
    expect(JSON.stringify(organizationLd(site))).not.toMatch(/telephone|contactPoint/)
  })
  it('numbers breadcrumbs from the home page with absolute addresses', () => {
    expect(breadcrumbLd(site, [{ name: 'Lake day-out', path: '/lake-day-out' }])).toEqual({
      '@type': 'BreadcrumbList',
      'itemListElement': [
        { '@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': 'https://example.test/' },
        { '@type': 'ListItem', 'position': 2, 'name': 'Lake day-out', 'item': 'https://example.test/lake-day-out' }
      ]
    })
  })
  it('lists an occasion\'s stops in order, linking only the published ones', () => {
    const [trip] = themeLd(site, records.themes[0]!, [{ slug: 'transfer', name: 'Transfer from Accra', published: false }, { slug: 'dodi-island-cruise', name: 'Island cruise', published: true }])
    expect(trip!.itinerary).toEqual({
      '@type': 'ItemList',
      'numberOfItems': 2,
      'itemListElement': [
        { '@type': 'ListItem', 'position': 1, 'name': 'Transfer from Accra' },
        { '@type': 'ListItem', 'position': 2, 'name': 'Island cruise', 'url': 'https://example.test/experiences/dodi-island-cruise' }
      ]
    })
    expect(themeLd(site, records.themes[0]!)[0]!.itinerary).toBeUndefined()
  })
  it('says what an experience\'s price is for, and where it sits under its partner', () => {
    const g = experienceLd(site, records.experiences[0]!, [{ q: 'Who runs it?', a: 'Dodi World runs it.' }])
    expect(g.map(n => n['@type'])).toEqual([['Product', 'TouristTrip'], 'FAQPage', 'BreadcrumbList'])
    expect((g[0]!.offers as Record<string, unknown>).priceSpecification).toEqual({ '@type': 'UnitPriceSpecification', 'price': '411.00', 'priceCurrency': 'GHS', 'unitText': 'person' })
    expect(JSON.stringify(g[2])).toContain('"name":"Dodi World","item":"https://example.test/partners/dodi-world"')
  })
  it('says where each is, on the property its type has, and nothing when the place isn\'t set (#1270)', () => {
    const e = { ...records.experiences[0]!, lat: 6.2959, lng: 0.051 }
    const geo = { '@type': 'GeoCoordinates', 'latitude': 6.2959, 'longitude': 0.051 }
    const node = (over: object) => experienceLd(site, { ...e, ...over })[0]!
    expect(node({ kind: 'stay_night', priceBasis: 'night' }).geo).toEqual(geo)
    expect(node({ kind: 'experience' }).itinerary).toEqual({ '@type': 'Place', 'name': 'Dodi jetty', geo })
    expect(node({ kind: 'experience', meetingPoint: null }).itinerary).toEqual({ '@type': 'Place', geo })
    expect(node({ kind: 'day_pass' }).geo).toBeUndefined()
    expect(node({ kind: 'meal' }).offers).toMatchObject({ availableAtOrFrom: { '@type': 'Place', 'name': 'Dodi jetty', geo } })
    expect(node({ kind: 'meal', guestPricePesewas: null }).availableChannel).toEqual({ '@type': 'ServiceChannel', 'serviceLocation': { '@type': 'Place', 'name': 'Dodi jetty', geo } })
    for (const over of [{ kind: 'transfer' }, { kind: 'add_on' }, { kind: 'stay_night', lat: null }, { kind: 'experience', lng: undefined }]) {
      expect(JSON.stringify(node(over))).not.toContain('GeoCoordinates')
    }
  })
  it('makes a stay a place to sleep, priced a night, under Stays', () => {
    const g = experienceLd(site, { ...records.experiences[0]!, kind: 'stay_night', priceBasis: 'night', maxGuests: 2 })
    expect(g[0]!['@type']).toEqual(['Product', 'Accommodation'])
    expect(g[0]!.provider).toBeUndefined()
    expect(g[0]!.occupancy).toEqual({ '@type': 'QuantitativeValue', 'maxValue': 2, 'unitText': 'people' })
    expect(g[0]!.timeRequired).toBeUndefined()
    expect((g[0]!.offers as { priceSpecification: { unitText: string } }).priceSpecification.unitText).toBe('night')
    expect(JSON.stringify(g.at(-1))).toContain('"name":"Stays","item":"https://example.test/stays"')
  })
  it('types a meal, a transfer or an add-on as a product, and one with no price as a service', () => {
    const meal = experienceLd(site, { ...records.experiences[0]!, kind: 'meal' })[0]!
    expect(meal['@type']).toBe('Product')
    expect(meal.provider).toBeUndefined()
    const unpriced = experienceLd(site, { ...records.experiences[0]!, kind: 'transfer', guestPricePesewas: null })[0]!
    expect(unpriced['@type']).toBe('Service')
    expect(unpriced.offers).toBeUndefined()
    expect(experienceLd(site, { ...records.experiences[0]!, guestPricePesewas: null })[0]!['@type']).toBe('TouristTrip')
  })
})
