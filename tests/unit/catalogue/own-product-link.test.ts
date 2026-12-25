/**
 * #750: a stay the host runs itself linked the host's name to /partners/senchi,
 * which is not a partner and answers 404. Nothing public links there.
 */
import { describe, expect, it } from 'vitest'
import { v1Experience, v1Partner } from '../../../layers/catalogue/shared/utils/apiV1'
import { experienceLd, llmsFullTxt, llmsTxt, sitemapXml, type GeoRecords, type GeoSite } from '../../../layers/catalogue/shared/utils/geo'

const site: GeoSite = { origin: 'https://example.test', appName: 'Senchi Experiences', bookingOpen: false, bookingOpensText: 'soon' }
const base = { description: null, priceBasis: 'per_person', guestPricePesewas: 30000, priceFrom: false, included: [], excluded: [], photos: [], meetingPoint: null, lat: null, lng: null, durationMinutes: 120, minGuests: 1, maxGuests: 6, noticeHours: 24, bookingMode: 'instant', updatedAt: '2026-12-24T00:00:00.000Z' }
const own = { ...base, slug: 'garden-supper', name: 'Garden supper', kind: 'experience', partnerName: 'Senchi Retreat', partnerSlug: 'senchi', partnerType: null, ownProduct: true }
const partners = { ...base, slug: 'dodi-island-cruise', name: 'Cruise', kind: 'experience', partnerName: 'Dodi World', partnerSlug: 'dodi-world', partnerType: 'cruise', ownProduct: false }
const records: GeoRecords = {
  themes: [],
  experiences: [own, partners],
  partners: [
    { slug: 'dodi-world', name: 'Dodi World', partnerType: 'cruise', updatedAt: base.updatedAt, noPage: false },
    { slug: 'senchi', name: 'Senchi Retreat', partnerType: 'other', updatedAt: base.updatedAt, noPage: true }
  ]
}

describe('a host\'s own product has no partner page', () => {
  it.each([
    ['the sitemap', () => sitemapXml(site, records)],
    ['llms.txt', () => llmsTxt(site, records)],
    ['llms-full.txt', () => llmsFullTxt(site, records)],
    ['its structured data', () => JSON.stringify(experienceLd(site, own, []))],
    ['the public API', () => JSON.stringify([v1Experience(own, site.origin), v1Partner(records.partners[1]!, site.origin)])]
  ])('%s never points at /partners/senchi', (_, output) => {
    expect(output()).not.toContain('/partners/senchi')
  })

  it('its breadcrumb is Home then the product, not the site\'s home page named after the host', () => {
    const crumbs = experienceLd(site, own, []).find(n => n['@type'] === 'BreadcrumbList') as { itemListElement: { name: string }[] }
    expect(crumbs.itemListElement.map(c => c.name)).toEqual(['Home', 'Garden supper'])
  })

  it('a partner\'s product still links to the partner', () => {
    for (const s of [sitemapXml(site, records), llmsTxt(site, records), llmsFullTxt(site, records), JSON.stringify(experienceLd(site, partners, []))]) {
      expect(s).toContain('https://example.test/partners/dodi-world')
    }
    expect(v1Experience(partners, site.origin).partner.url).toBe('https://example.test/partners/dodi-world')
  })
})
