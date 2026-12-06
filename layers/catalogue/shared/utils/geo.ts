/**
 * GEO and search: the sitemap, robots.txt, llms.txt and JSON-LD, all built
 * from published records only (#27, #117, D34). Pure functions, shared by
 * the server routes and the guest pages, unit-tested in
 * tests/unit/catalogue/geo.test.ts. Nothing here may carry a draft, a net
 * rate, a placeholder partner or any guest data.
 */
import { bookingModeLabel, formatCedis, priceBasisLabel } from './money'

export interface GeoTheme {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  tagline: string | null
  summary: string | null
  faqs: { q: string, a: string }[]
  updatedAt: string
}

export interface GeoExperience {
  slug: string
  name: string
  /** experience | meal | day_pass | stay_night | transfer | add_on (optional for older fixtures) */
  kind?: string
  description: string | null
  partnerName: string
  partnerSlug: string
  guestPricePesewas: number | null
  priceBasis: string
  durationMinutes: number | null
  minGuests: number
  maxGuests: number | null
  /** Stays: the fewest nights whatever the arrival day (optional for older fixtures) */
  minNights?: number
  /** Hours' notice the partner needs (optional for older fixtures) */
  noticeHours?: number | null
  included: string[]
  excluded: string[]
  photos: { src: string, alt: string, credit?: string }[]
  meetingPoint: string | null
  bookingMode: string
  updatedAt: string
}

export interface GeoPartner {
  slug: string
  name: string
  partnerType: string
  updatedAt: string
}

export interface GeoRecords {
  themes: GeoTheme[]
  experiences: GeoExperience[]
  partners: GeoPartner[]
}

export interface GeoSite {
  origin: string
  appName: string
  bookingOpen: boolean
  bookingOpensText: string
}

/** Crawlers for AI search and assistants, named so they are explicitly welcome (D34) */
export const AI_CRAWLERS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended'] as const

/** Never crawled: the back office, checkout, bookings, the API and sign-in pages */
export const PRIVATE_PATHS = ['/admin', '/checkout', '/booking', '/api/', '/signin', '/signup', '/forgot-password', '/reset-password', '/accept-invitation'] as const

export const trimOrigin = (origin: string) => origin.replace(/\/+$/, '')

const url = (site: Pick<GeoSite, 'origin'>, path: string) => `${trimOrigin(site.origin)}${path}`

export const themeUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, `/${slug}`)
export const experienceUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, `/experiences/${slug}`)
export const partnerUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, `/partners/${slug}`)

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
const day = (iso: string) => iso.slice(0, 10)

export function sitemapXml(site: Pick<GeoSite, 'origin'>, r: GeoRecords): string {
  const newest = [...r.themes, ...r.experiences].map(x => x.updatedAt).sort().at(-1)
  const entries: { loc: string, lastmod?: string }[] = [
    { loc: url(site, '/'), lastmod: newest && day(newest) },
    ...r.themes.map(t => ({ loc: themeUrl(site, t.slug), lastmod: day(t.updatedAt) })),
    ...r.experiences.map(e => ({ loc: experienceUrl(site, e.slug), lastmod: day(e.updatedAt) })),
    ...r.partners.map(p => ({ loc: partnerUrl(site, p.slug), lastmod: day(p.updatedAt) }))
  ]
  const body = entries
    .map(e => `  <url><loc>${xml(e.loc)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}</url>`)
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
}

export function robotsTxt(site: Pick<GeoSite, 'origin'>): string {
  const rules = ['Allow: /', ...PRIVATE_PATHS.map(p => `Disallow: ${p}`)].join('\n')
  return [
    'User-agent: *',
    rules,
    '',
    '# AI search and assistants are welcome on the public pages (D34)',
    ...AI_CRAWLERS.map(b => `User-agent: ${b}`),
    rules,
    '',
    `Sitemap: ${url(site, '/sitemap.xml')}`,
    ''
  ].join('\n')
}

/** Markdown link text and plain lines: no brackets or line breaks that could change the structure */
const md = (s: string) => s.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim()

const hoursText = (m: number | null) => !m ? null : m % 60 === 0 ? `${m / 60} hours` : `${Math.floor(m / 60)} h ${m % 60} min`

function priceText(e: GeoExperience): string | null {
  const p = formatCedis(e.guestPricePesewas)
  if (!p) return null
  const basis = priceBasisLabel(e.priceBasis)
  return basis ? `${p} ${basis}` : p
}

function bookingLine(site: GeoSite): string {
  return site.bookingOpen
    ? 'Guests plan and pay on the site by mobile money or card.'
    : `Online booking opens in ${site.bookingOpensText}; until then each occasion page takes sign-ups so we can tell people when it opens.`
}

function intro(site: GeoSite): string[] {
  return [
    `# ${site.appName}`,
    '',
    `> ${site.appName} plans and books experiences at Senchi on the Volta in Ghana, about two hours from Accra: day trips, weekends and stays for occasions such as birthdays, honeymoons, team days out and funerals. We arrange the transport, the boat, the food and the stay with licensed local partners, and prices are in Ghana cedis.`,
    '',
    bookingLine(site)
  ]
}

export function llmsTxt(site: GeoSite, r: GeoRecords): string {
  const lines = [...intro(site), '', '## Occasions', '']
  for (const t of r.themes) {
    const note = md([t.tagline, t.status === 'interest' ? 'Coming soon' : null].filter(Boolean).join(' '))
    lines.push(`- [${md(t.name)}](${themeUrl(site, t.slug)})${note ? `: ${note}` : ''}`)
  }
  if (r.experiences.length) {
    lines.push('', '## Experiences', '')
    for (const e of r.experiences) {
      const bits = [`run by ${md(e.partnerName)}`, priceText(e), hoursText(e.durationMinutes)].filter(Boolean).join(', ')
      lines.push(`- [${md(e.name)}](${experienceUrl(site, e.slug)}): ${bits}`)
    }
  }
  if (r.partners.length) {
    lines.push('', '## Partners', '')
    for (const p of r.partners) lines.push(`- [${md(p.name)}](${partnerUrl(site, p.slug)})`)
  }
  lines.push('', '## API', '', `- [Public API (OpenAPI 3.1)](${url(site, '/api/v1/openapi.json')}): the same occasions, experiences and partners as JSON, plus day-by-day availability and the price for a group, and a booking path for assistants (quote, a 15-minute hold, a payment link the person opens to agree and pay); no key needed`)
  lines.push('', '## Optional', '', `- [Everything above in full](${url(site, '/llms-full.txt')}): each occasion's questions and answers and each experience's details`, '')
  return lines.join('\n')
}

export function llmsFullTxt(site: GeoSite, r: GeoRecords): string {
  const lines = [...intro(site)]
  lines.push('', '## Occasions')
  for (const t of r.themes) {
    lines.push('', `### ${md(t.name)}`, '', `Page: ${themeUrl(site, t.slug)}`)
    if (t.status === 'interest') lines.push('Status: coming soon; the page takes sign-ups.')
    if (t.tagline) lines.push('', md(t.tagline))
    if (t.summary) lines.push('', md(t.summary))
    for (const f of t.faqs) lines.push('', `**${md(f.q)}**`, md(f.a))
  }
  if (r.experiences.length) {
    lines.push('', '## Experiences')
    for (const e of r.experiences) {
      lines.push('', `### ${md(e.name)}`, '', `Page: ${experienceUrl(site, e.slug)}`, `Run by: ${md(e.partnerName)} (${partnerUrl(site, e.partnerSlug)})`)
      const price = priceText(e)
      if (price) lines.push(`Price: ${price}, fees included`)
      const h = hoursText(e.durationMinutes)
      if (h) lines.push(`Duration: ${h}`)
      lines.push(`Group size: ${e.maxGuests ? `${e.minGuests} to ${e.maxGuests}` : `from ${e.minGuests}`}`)
      const mode = bookingModeLabel(e.bookingMode)
      if (mode) lines.push(`Booking: ${mode.toLowerCase()}`)
      if (e.meetingPoint) lines.push(`Meeting point: ${md(e.meetingPoint)}`)
      if (e.description) lines.push('', md(e.description))
      if (e.included.length) lines.push('', `Included: ${e.included.map(md).join('; ')}`)
    }
  }
  lines.push('')
  return lines.join('\n')
}

/* ---------- JSON-LD (schema.org) ---------- */

type Ld = Record<string, unknown>

export function organizationLd(site: GeoSite): Ld[] {
  const home = url(site, '/')
  return [
    { '@type': 'Organization', '@id': `${home}#82brands`, 'name': '82Brands' },
    {
      '@type': 'TravelAgency',
      '@id': `${home}#agency`,
      'name': site.appName,
      'url': home,
      'description': `Experiences at Senchi on the Volta in Ghana: day trips, weekends and stays for occasions, arranged with licensed local partners.`,
      'areaServed': { '@type': 'Country', 'name': 'Ghana' },
      'currenciesAccepted': 'GHS',
      'paymentAccepted': 'Mobile money, card',
      'parentOrganization': { '@id': `${home}#82brands` }
    },
    { '@type': 'WebSite', '@id': `${home}#site`, 'name': site.appName, 'url': home, 'publisher': { '@id': `${home}#agency` } }
  ]
}

export function faqLd(faqs: { q: string, a: string }[]): Ld | null {
  if (!faqs.length) return null
  return { '@type': 'FAQPage', 'mainEntity': faqs.map(f => ({ '@type': 'Question', 'name': f.q, 'acceptedAnswer': { '@type': 'Answer', 'text': f.a } })) }
}

export function themeLd(site: GeoSite, t: Pick<GeoTheme, 'slug' | 'name' | 'tagline' | 'summary' | 'faqs'>): Ld[] {
  const trip: Ld = {
    '@type': 'TouristTrip',
    'name': t.name,
    'url': themeUrl(site, t.slug),
    'description': t.summary || t.tagline || undefined,
    'provider': { '@id': `${url(site, '/')}#agency` },
    'touristType': t.name
  }
  return [trip, faqLd(t.faqs)].filter(Boolean) as Ld[]
}

export function experienceLd(site: GeoSite, e: Pick<GeoExperience, 'slug' | 'name' | 'description' | 'partnerName' | 'partnerSlug' | 'guestPricePesewas' | 'durationMinutes'>): Ld[] {
  const page = experienceUrl(site, e.slug)
  const node: Ld = {
    '@type': ['Product', 'TouristTrip'],
    'name': e.name,
    'url': page,
    'description': e.description ?? undefined,
    'brand': { '@type': 'Organization', 'name': e.partnerName, 'url': partnerUrl(site, e.partnerSlug) },
    'provider': { '@type': 'LocalBusiness', 'name': e.partnerName, 'url': partnerUrl(site, e.partnerSlug) }
  }
  if (e.durationMinutes) node.timeRequired = `PT${Math.floor(e.durationMinutes / 60)}H${e.durationMinutes % 60 ? `${e.durationMinutes % 60}M` : ''}`
  if (e.guestPricePesewas) {
    node.offers = {
      '@type': 'Offer',
      'url': page,
      'priceCurrency': 'GHS',
      'price': (e.guestPricePesewas / 100).toFixed(2),
      'availability': site.bookingOpen ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder',
      'seller': { '@id': `${url(site, '/')}#agency` }
    }
  }
  return [node]
}

export function partnerLd(site: GeoSite, p: { slug: string, name: string, products: { slug: string, name: string }[] }): Ld[] {
  return [{
    '@type': 'LocalBusiness',
    'name': p.name,
    'url': partnerUrl(site, p.slug),
    'areaServed': { '@type': 'Place', 'name': 'Senchi and the Volta, Ghana' },
    'makesOffer': p.products.map(x => ({ '@type': 'Offer', 'itemOffered': { '@type': 'Service', 'name': x.name, 'url': experienceUrl(site, x.slug) } }))
  }]
}

/** One `<script type="application/ld+json">` for a page; `<` escaped so text can never close the tag */
export function ldScript(nodes: Ld[]): { type: string, innerHTML: string }[] {
  if (!nodes.length) return []
  return [{ type: 'application/ld+json', innerHTML: JSON.stringify({ '@context': 'https://schema.org', '@graph': nodes }).replace(/</g, '\\u003c') }]
}
