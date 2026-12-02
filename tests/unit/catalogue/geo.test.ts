/**
 * GEO and search (#27, #117): the sitemap, robots.txt, llms.txt and JSON-LD
 * are built from published records, escape what they print, and welcome
 * AI crawlers without opening the back office.
 */
import { describe, expect, it } from 'vitest'
import { AI_CRAWLERS, experienceLd, ldScript, llmsFullTxt, llmsTxt, organizationLd, partnerLd, robotsTxt, sitemapXml, themeLd, type GeoRecords, type GeoSite } from '../../../layers/catalogue/shared/utils/geo'

const site: GeoSite = { origin: 'https://example.test/', appName: 'Senchi Experiences', bookingOpen: false, bookingOpensText: 'February 2027' }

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
    expect(t.startsWith('# Senchi Experiences\n\n> ')).toBe(true)
    expect(t).toContain('Online booking opens in February 2027')
  })
  it('links each record and gives the price with its basis', () => {
    expect(t).toContain('- [Lake day-out](https://example.test/lake-day-out): A day on the Volta.')
    expect(t).toContain('Honeymoon](https://example.test/honeymoon): Coming soon')
    expect(t).toContain('- [Dodi Island cruise 2 h](https://example.test/experiences/dodi-island-cruise): run by Dodi World, GH₵411 a person, 2 h 30 min')
    expect(t).toContain('https://example.test/llms-full.txt')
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
})

describe('JSON-LD', () => {
  it('describes the agency under 82Brands', () => {
    const g = organizationLd(site)
    expect(g.map(n => n['@type'])).toEqual(['Organization', 'TravelAgency', 'WebSite'])
    expect(g[1]!.url).toBe('https://example.test/')
  })
  it('makes a trip and its FAQ for a theme', () => {
    const g = themeLd(site, records.themes[0]!)
    expect(g.map(n => n['@type'])).toEqual(['TouristTrip', 'FAQPage'])
    expect(themeLd(site, records.themes[1]!).length).toBe(1)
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
