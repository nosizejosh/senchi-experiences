/**
 * GEO and search: the sitemap, robots.txt, llms.txt and JSON-LD, all built
 * from published records only (#27, #117, D34). Pure functions, shared by
 * the server routes and the guest pages, unit-tested in
 * tests/unit/catalogue/geo.test.ts. Nothing here may carry a draft, a net
 * rate, a placeholder partner or any guest data.
 */
import { occasionPath } from '../../../themes/shared/utils/occasionAddress'
import { bookingModeLabel, unitPriceWords } from './money'
import { rateRows, type StayRates } from './stayRates'
import { productFaqs, type FaqFacts } from './productFaqs'
import { START_PLACES } from './nearYou'
import type { RefundTier } from './cancellation'
import type { SiteBrand } from '../../../themes/shared/utils/siteBrand'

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
  /** The host runs it itself: it has no partner page, so nothing links to /partners/<host> (#750) */
  ownProduct?: boolean
  guestPricePesewas: number | null
  /** A stay whose weekend or peak nights cost more (#209): its price is the lowest, "from" (optional for older fixtures) */
  priceFrom?: boolean
  /** Its weekend and peak prices and dates; null with one price */
  rates?: StayRates | null
  priceBasis: string
  durationMinutes: number | null
  minGuests: number
  maxGuests: number | null
  /** Stays: the fewest nights whatever the arrival day (optional for older fixtures) */
  minNights?: number
  /** Stays: who may stay (#866; optional for older fixtures) */
  adultsOnly?: boolean
  cots?: number | null
  /** Hours' notice the partner needs (optional for older fixtures) */
  noticeHours?: number | null
  included: string[]
  excluded: string[]
  photos: { src: string, alt: string, credit?: string }[]
  meetingPoint: string | null
  /** Where it happens (#131, #135), when the host set it (optional for older fixtures) */
  lat?: number | null
  lng?: number | null
  bookingMode: string
  updatedAt: string
  /** Its own cancellation terms as guest terms (D75); null when the booking's apply (optional for older fixtures) */
  ownTerms?: RefundTier[] | null
  /** When it runs, as its page shows it: rules still in force, closed days in the next 90 (optional for older fixtures) */
  schedule?: FaqFacts['schedule']
  /** It has a published treasure trail, at /trail/<slug> (#128; optional for older fixtures) */
  trail?: boolean
  /** An airport pick-up (#540, D262): big bags a car, and children's seats (null: not said); null for anything else */
  pickup?: { bagsPerCar: number, childSeats: number | null, /** minutes from landing to the car leaving */ waitMinutes: number } | null
  /** An airport drop-off for the flight home (#644, D298); null for anything else */
  dropoff?: { bagsPerCar: number, childSeats: number | null, /** minutes at the airport before the flight */ leadMinutes: number } | null
  /** The same for each vehicle of one ride (#1083, D419); null for anything else */
  ride?: string | null
  vehicle?: string | null
  /** What guests who went gave it, once enough have (#774, D464; optional for older fixtures) */
  rating?: { average: number, count: number } | null
}

export interface GeoPartner {
  slug: string
  name: string
  partnerType: string
  updatedAt: string
  /** A host selling only its own products: listed, with no page at /partners/<slug> (#750) */
  noPage?: boolean
  /** From its products that show theirs (#774, D464; optional for older fixtures) */
  rating?: { average: number, count: number } | null
}

export interface GeoRecords {
  themes: GeoTheme[]
  experiences: GeoExperience[]
  partners: GeoPartner[]
  /** The places with a page of stays near them (#1270, D469): towns with a stay, and where guests start */
  stayPlaces?: Array<{ slug: string, name: string }>
}

/** A tour organiser with an open page (#1066) */
export interface GeoOrganiser { slug: string, name: string, line: string, updatedAt: string }

/** The guide's pages (#1128): an area's, and a place's with the sentence that says what it is. None says more than its page */
export interface GeoGuide { areas: Array<{ slug: string, name: string, places: number, bookable: number, updatedAt: string }>, places: Array<{ slug: string, title: string, lead: string, town: string | null, area: string, bookable: boolean, updatedAt: string }> }

export interface GeoSite {
  origin: string
  /** The platform's name (D355) */
  appName: string
  /** Its short form when it has one of its own, and its own address: for the JSON-LD */
  shortName?: string
  brandUrl?: string
  bookingOpen: boolean
  bookingOpensText: string
  /** The seller of record the product pages name (D6, D62); llms-full.txt's answers use it as the pages do */
  sellerName?: string
  /** The launch cancellation terms now (System → Themes, #659): the product answers say them as the pages do */
  launchTerms?: Array<{ minDaysBefore: number, refundPercent: number }>
}

/** The brand as the structured data and llms.txt name it */
export const geoBrand = (b: Pick<SiteBrand, 'name' | 'short' | 'url'>): Pick<GeoSite, 'appName' | 'shortName' | 'brandUrl'> => ({ appName: b.name, shortName: b.short, brandUrl: b.url })

/** Crawlers for AI search and assistants, named so they are explicitly welcome (D34) */
export const AI_CRAWLERS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended'] as const

/** Never crawled: the back office, checkout, bookings, the API and sign-in pages */
export const PRIVATE_PATHS = ['/admin', '/checkout', '/booking', '/api/', '/signin', '/signup', '/forgot-password', '/reset-password', '/accept-invitation'] as const

export const trimOrigin = (origin: string) => origin.replace(/\/+$/, '')

const url = (site: Pick<GeoSite, 'origin'>, path: string) => `${trimOrigin(site.origin)}${path}`

export const themeUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, occasionPath(slug))
export const experienceUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, `/experiences/${slug}`)
/** Guest help (#334, D183): /help, and one page per question */
export const helpUrl = (site: Pick<GeoSite, 'origin'>, slug?: string) => url(site, slug ? `/help/${slug}` : '/help')
/** A guest help question, for the sitemap and llms.txt */
export interface HelpLink { slug: string, question: string, topic: string, answer: string }

/** The /near pages (#131, D182): one per starting place */
export const nearUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, `/near/${slug}`)
/** The Stays door, and stays near a place (#1270, D469) */
export const staysUrl = (site: Pick<GeoSite, 'origin'>) => url(site, '/stays')
export const staysNearUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, `/stays/near/${slug}`)
export const trailUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, `/trail/${slug}`)
export const partnerUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, `/partners/${slug}`)

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
const day = (iso: string) => iso.slice(0, 10)

export const organiserUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, `/o/${slug}`)

export const guideUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, `/guide/${slug}`)
export const guideAreaUrl = (site: Pick<GeoSite, 'origin'>, slug: string) => url(site, `/guide/in/${slug}`)

export function sitemapXml(site: Pick<GeoSite, 'origin'>, r: GeoRecords, help: HelpLink[] = [], organisers: GeoOrganiser[] = [], guide: GeoGuide = { areas: [], places: [] }): string {
  const newest = [...r.themes, ...r.experiences].map(x => x.updatedAt).sort().at(-1)
  const newestStay = r.experiences.filter(e => e.kind === 'stay_night').map(e => e.updatedAt).sort().at(-1)
  const stayDay = newestStay && day(newestStay)
  const entries: { loc: string, lastmod?: string }[] = [
    { loc: url(site, '/'), lastmod: newest && day(newest) },
    ...r.themes.map(t => ({ loc: themeUrl(site, t.slug), lastmod: day(t.updatedAt) })),
    ...r.experiences.map(e => ({ loc: experienceUrl(site, e.slug), lastmod: day(e.updatedAt) })),
    ...r.experiences.filter(e => e.trail).map(e => ({ loc: trailUrl(site, e.slug), lastmod: day(e.updatedAt) })),
    ...r.partners.filter(p => !p.noPage).map(p => ({ loc: partnerUrl(site, p.slug), lastmod: day(p.updatedAt) })),
    // Tour organisers whose page is open (#1066)
    ...organisers.map(o => ({ loc: organiserUrl(site, o.slug), lastmod: day(o.updatedAt) })),
    // The guide (#1128): an area with a place in it, and each place, whether or not it can be booked yet
    ...guide.areas.map(a => ({ loc: guideAreaUrl(site, a.slug), lastmod: day(a.updatedAt) })),
    ...guide.places.map(p => ({ loc: guideUrl(site, p.slug), lastmod: day(p.updatedAt) })),
    // Near a place (#131): only once something has a place, dated like the newest of those
    ...(r.experiences.some(e => e.lat != null) ? START_PLACES.map(p => ({ loc: nearUrl(site, p.slug), lastmod: day(r.experiences.filter(e => e.lat != null).map(e => e.updatedAt).sort().at(-1)!) })) : []),
    // The Stays door, and a page for each place with stays near it (#1270)
    ...(stayDay ? [{ loc: staysUrl(site), lastmod: stayDay }, ...(r.stayPlaces ?? []).map(p => ({ loc: staysNearUrl(site, p.slug), lastmod: stayDay }))] : []),
    // Guest help (#334): written in the repository, so no date of its own
    ...(help.length ? [{ loc: helpUrl(site) }, ...help.map(h => ({ loc: helpUrl(site, h.slug) }))] : [])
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
/** An answer on its own line, word for word as the page shows it: only line breaks are folded, since nothing links from it */
const line = (s: string) => s.replace(/\s+/g, ' ').trim()

const hoursText = (m: number | null) => !m ? null : m % 60 === 0 ? `${m / 60} hours` : `${Math.floor(m / 60)} h ${m % 60} min`

function priceText(e: GeoExperience): string | null {
  return unitPriceWords(e)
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
    `> ${site.appName} plans and books experiences at Senchi in Ghana, a walled garden retreat on the Accra–Akosombo road about 90 minutes from Accra and 15 minutes from the Volta lake: day trips, weekends and stays for occasions such as birthdays, honeymoons, team days out and funerals. We arrange the transport, the boat, the food and the stay with licensed local partners, and prices are in Ghana cedis.`,
    '',
    bookingLine(site)
  ]
}

/** Group trips anyone can join, and who runs them (#1066); nothing while no organiser's page is open */
const organiserLines = (site: GeoSite, organisers: GeoOrganiser[]) => organisers.length
  ? ['', '## Group trips to join', '', 'People who run group trips. Each traveller joins from the trip\'s page, which costs nothing, and pays their own share there once the trip is booked.', '', ...organisers.map(o => `- [${md(o.name)}](${organiserUrl(site, o.slug)})${o.line ? `: ${md(o.line)}` : ''}`), `- [Trips open to join, as JSON](${url(site, '/api/v1/trips')}): the day, the price a person and the places left`]
  : []

/** Places that are hard to find anywhere else (#1128); nothing while the guide is off. One that can't be booked yet says so */
const guideLines = (site: GeoSite, guide: GeoGuide) => guide.places.length
  ? ['', '## The guide', '', 'Things to do we know of, and how far we have come with each. Where one can\'t be booked yet, its page takes a number or an email and we write once, when it can.', '', ...guide.areas.map(a => `- [The guide: ${md(a.name)}](${guideAreaUrl(site, a.slug)}): ${a.places} ${a.places === 1 ? 'place' : 'places'}, ${a.bookable} to book now`), ...guide.places.map(p => `- [${md(p.title)}](${guideUrl(site, p.slug)}): ${md(p.lead)} ${md(p.town ? `Near ${p.town}` : p.area)}. ${p.bookable ? 'Can be booked.' : 'Can\'t be booked yet.'}`)]
  : []

export function llmsTxt(site: GeoSite, r: GeoRecords, help: HelpLink[] = [], organisers: GeoOrganiser[] = [], guide: GeoGuide = { areas: [], places: [] }): string {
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
  if (r.experiences.some(e => e.lat != null)) {
    // Near a place (#131, D182): the same things by travel time from each starting place
    lines.push('', '## By travel time', '')
    for (const p of START_PLACES) lines.push(`- [Near ${md(p.name)}](${nearUrl(site, p.slug)}): what's on, in bands by road time from ${md(p.name)} (an estimate)`)
  }
  if (r.stayPlaces?.length) {
    lines.push('', '## Stays by place', '', `- [Every stay](${staysUrl(site)}): what is free, for the days a person gives`)
    for (const p of r.stayPlaces) lines.push(`- [Stays near ${md(p.name)}](${staysNearUrl(site, p.slug)}): the nearest first, with the time by road (an estimate)`)
  }
  const paged = r.partners.filter(p => !p.noPage)
  if (paged.length) {
    lines.push('', '## Partners', '')
    for (const p of paged) lines.push(`- [${md(p.name)}](${partnerUrl(site, p.slug)})`)
  }
  lines.push(...guideLines(site, guide))
  lines.push(...organiserLines(site, organisers))
  if (help.length) {
    // Guest help (#334, D183): each answer on its own page, answer first
    lines.push('', '## Help', '', `- [Help](${helpUrl(site)}): cancelling, paying, getting there and what to bring`)
    for (const h of help) lines.push(`- [${md(h.question)}](${helpUrl(site, h.slug)}): ${md(h.topic)}`)
  }
  lines.push('', '## API', '', `- [Public API (OpenAPI 3.1)](${url(site, '/api/v1/openapi.json')}): the same occasions, experiences and partners as JSON, plus day-by-day availability and the price for a group, and a booking path for assistants (quote, a 15-minute hold, a payment link the person opens to agree and pay); no key needed`)
  lines.push(`- [MCP server](${url(site, '/mcp')}): the same as tools an assistant can call over Streamable HTTP (search, availability, a quote, a 15-minute hold with the payment link for the person, the booking's status); no key needed`)
  lines.push('', '## Optional', '', `- [Everything above in full](${url(site, '/llms-full.txt')}): each occasion's questions and answers, and each experience's and stay's details and Questions`, '')
  return lines.join('\n')
}

export function llmsFullTxt(site: GeoSite, r: GeoRecords, help: HelpLink[] = [], organisers: GeoOrganiser[] = [], guide: GeoGuide = { areas: [], places: [] }): string {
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
      lines.push('', `### ${md(e.name)}`, '', `Page: ${experienceUrl(site, e.slug)}`, `Run by: ${md(e.partnerName)}${e.ownProduct ? '' : ` (${partnerUrl(site, e.partnerSlug)})`}`)
      const price = priceText(e)
      if (price) lines.push(`Price: ${price}, fees included`)
      const h = hoursText(e.durationMinutes)
      if (h) lines.push(`Duration: ${h}`)
      lines.push(`Group size: ${e.maxGuests ? `${e.minGuests} to ${e.maxGuests}` : `from ${e.minGuests}`}${e.adultsOnly ? ', adults only' : ''}${e.cots ? `; ${e.cots === 1 ? 'a cot' : `${e.cots} cots`} if asked for` : ''}`)
      const mode = bookingModeLabel(e.bookingMode)
      if (mode) lines.push(`Booking: ${mode.toLowerCase()}`)
      if (e.meetingPoint) lines.push(`Meeting point: ${md(e.meetingPoint)}`)
      if (e.description) lines.push('', md(e.description))
      if (e.included.length) lines.push('', `Included: ${e.included.map(md).join('; ')}`)
      // The same questions and answers as the product's page (D96, #391), so an assistant needn't fetch each page
      const faqs = productFaqs({ ...e, kind: e.kind ?? 'experience', launchTerms: site.launchTerms }, site.sellerName ?? '')
      if (faqs.length) lines.push('', '#### Questions')
      for (const f of faqs) lines.push('', `**${line(f.q)}**`, line(f.a))
    }
  }
  lines.push(...guideLines(site, guide))
  lines.push(...organiserLines(site, organisers))
  if (help.length) {
    // Guest help (#334): each answer's first paragraph, with its page for the detail
    lines.push('', '## Help')
    for (const h of help) lines.push('', `**${line(h.question)}**`, `${line(h.answer)} [More](${helpUrl(site, h.slug)})`)
  }
  lines.push('')
  return lines.join('\n')
}

/* ---------- JSON-LD (schema.org) ---------- */

type Ld = Record<string, unknown>

export function organizationLd(site: GeoSite): Ld[] {
  const home = url(site, '/')
  const agency: Ld = {
    '@type': 'TravelAgency',
    '@id': `${home}#agency`,
    'name': site.appName,
    ...(site.shortName && site.shortName !== site.appName ? { alternateName: site.shortName } : {}),
    'url': site.brandUrl || home,
    'logo': url(site, '/icons/icon-512.png'),
    'description': `Experiences at Senchi in Ghana, 90 minutes from Accra and 15 minutes from the Volta lake: day trips, weekends and stays for occasions, arranged with licensed local partners.`,
    'address': { '@type': 'PostalAddress', 'addressLocality': 'Accra', 'addressCountry': 'GH' },
    'areaServed': { '@type': 'Country', 'name': 'Ghana' },
    'currenciesAccepted': 'GHS',
    'paymentAccepted': 'Mobile money, card',
    'parentOrganization': { '@id': `${home}#82brands` }
  }
  // No contactPoint yet: the WhatsApp number is Josh's placeholder until the business line (#189),
  // and search engines keep a published number long after it changes
  return [
    { '@type': 'Organization', '@id': `${home}#82brands`, 'name': '82Brands' },
    agency,
    { '@type': 'WebSite', '@id': `${home}#site`, 'name': site.appName, 'url': home, 'publisher': { '@id': `${home}#agency` } }
  ]
}

/** Where a page sits, for search results (#50): the home page, then each step to the page */
export function breadcrumbLd(site: Pick<GeoSite, 'origin'>, steps: { name: string, path: string }[]): Ld {
  return {
    '@type': 'BreadcrumbList',
    'itemListElement': [{ name: 'Home', path: '/' }, ...steps].map((s, i) => ({ '@type': 'ListItem', 'position': i + 1, 'name': s.name, 'item': url(site, s.path) }))
  }
}

export function faqLd(faqs: { q: string, a: string }[]): Ld | null {
  if (!faqs.length) return null
  return { '@type': 'FAQPage', 'mainEntity': faqs.map(f => ({ '@type': 'Question', 'name': f.q, 'acceptedAnswer': { '@type': 'Answer', 'text': f.a } })) }
}

export function themeLd(site: GeoSite, t: Pick<GeoTheme, 'slug' | 'name' | 'tagline' | 'summary' | 'faqs'>, stops: { slug: string, name: string, published: boolean }[] = []): Ld[] {
  const trip: Ld = {
    '@type': 'TouristTrip',
    'name': t.name,
    'url': themeUrl(site, t.slug),
    'description': t.summary || t.tagline || undefined,
    'provider': { '@id': `${url(site, '/')}#agency` },
    'touristType': t.name
  }
  // The day's stops in order (#50); only published ones link to their page
  if (stops.length) {
    trip.itinerary = {
      '@type': 'ItemList',
      'numberOfItems': stops.length,
      'itemListElement': stops.map((x, i) => ({ '@type': 'ListItem', 'position': i + 1, 'name': x.name, ...(x.published ? { url: experienceUrl(site, x.slug) } : {}) }))
    }
  }
  return [trip, faqLd(t.faqs), breadcrumbLd(site, [{ name: t.name, path: occasionPath(t.slug) }])].filter(Boolean) as Ld[]
}

const UNIT: Record<string, string> = { per_person: 'person', group: 'group', car: 'car', night: 'night' }

/** A partner's checks in date that have an issuer, as schema.org credentials (#136): the same facts the page shows */
type LdCheck = { line: string, until: string, issuer: string | null }
export function credentialsLd(checks: LdCheck[] | null | undefined): Ld[] {
  return (checks ?? []).filter(c => c.issuer).map(c => ({
    '@type': 'EducationalOccupationalCredential',
    'name': c.line,
    'recognizedBy': { '@type': 'GovernmentOrganization', 'name': c.issuer },
    'expires': c.until
  }))
}

export function experienceLd(
  site: GeoSite,
  e: Pick<GeoExperience, 'slug' | 'name' | 'description' | 'partnerName' | 'partnerSlug' | 'guestPricePesewas' | 'durationMinutes'> & Partial<Pick<GeoExperience, 'ownProduct' | 'kind' | 'priceBasis' | 'priceFrom' | 'maxGuests' | 'rates' | 'meetingPoint' | 'lat' | 'lng'>> & { trust?: { checks?: LdCheck[] } | null, /** From guests who went, once enough have rated it (#742) */ rating?: { average: number, count: number } | null },
  faqs: { q: string, a: string }[] = []
): Ld[] {
  const page = experienceUrl(site, e.slug)
  const stay = e.kind === 'stay_night'
  // What the page is (#50, D96): a stay is a place to sleep, an experience or day pass a trip,
  // a meal, transfer or add-on a plain product or service. Product only with a price, as search
  // engines want an offer on every Product
  const trip = !e.kind || e.kind === 'experience' || e.kind === 'day_pass'
  const priced = !!e.guestPricePesewas
  const kind = stay ? 'Accommodation' : trip ? 'TouristTrip' : priced ? null : 'Service'
  const types = [priced ? 'Product' : null, kind].filter(Boolean) as string[]
  const credentials = credentialsLd(e.trust?.checks)
  // A host's own product names the host at the site's address: it has no partner page (#750)
  const partner = { name: e.partnerName, url: e.ownProduct ? url(site, '/') : partnerUrl(site, e.partnerSlug) }
  const node: Ld = {
    '@type': types.length === 1 ? types[0] : types,
    'name': e.name,
    'url': page,
    'description': e.description ?? undefined,
    // brand on a Product or Service, provider on a trip or service: each where schema.org defines it
    ...(priced || kind === 'Service' ? { brand: { '@type': 'Organization', ...partner } } : {}),
    // The partner's checks in date, on the one who runs it (#136)
    ...(kind === 'TouristTrip' || kind === 'Service' ? { provider: { '@type': 'LocalBusiness', ...partner, ...(credentials.length ? { hasCredential: credentials } : {}) } } : {})
  }
  // The same average and count the page shows (D96), on the types schema.org gives a rating to: never on a trip with no price
  if (e.rating && (priced || kind === 'Service')) node.aggregateRating = { '@type': 'AggregateRating', 'ratingValue': e.rating.average, 'ratingCount': e.rating.count, 'bestRating': 5, 'worstRating': 1 }
  if (e.durationMinutes && !stay) node.timeRequired = `PT${Math.floor(e.durationMinutes / 60)}H${e.durationMinutes % 60 ? `${e.durationMinutes % 60}M` : ''}`
  if (stay && e.maxGuests) node.occupancy = { '@type': 'QuantitativeValue', 'maxValue': e.maxGuests, 'unitText': 'people' }
  if (e.guestPricePesewas) {
    const price = (e.guestPricePesewas / 100).toFixed(2)
    const unit = e.priceBasis ? UNIT[e.priceBasis] : undefined
    // A stay with weekend or peak nights (#209): the lowest and highest a night, as its page lists them
    // A ride priced by the trip has a lowest and no highest (#1121)
    const lowestOnly = !!e.priceFrom && e.priceBasis !== 'night'
    const high = Math.max(e.guestPricePesewas, ...rateRows(e.guestPricePesewas, e.rates, new Date().toISOString().slice(0, 10)).map(r => r.pricePesewas))
    node.offers = {
      '@type': high > e.guestPricePesewas || lowestOnly ? 'AggregateOffer' : 'Offer',
      'url': page,
      'priceCurrency': 'GHS',
      ...(high > e.guestPricePesewas ? { lowPrice: price, highPrice: (high / 100).toFixed(2) } : lowestOnly ? { lowPrice: price } : { price }),
      // What the price is for: a person, a group, a car or a night
      ...(unit && high === e.guestPricePesewas && !lowestOnly ? { priceSpecification: { '@type': 'UnitPriceSpecification', price, 'priceCurrency': 'GHS', 'unitText': unit } } : {}),
      'availability': site.bookingOpen ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder',
      'seller': { '@id': `${url(site, '/')}#agency` }
    }
  }
  // Where it happens (#1270, D34, D469), on the property schema.org gives each type. A transfer or an
  // add-on has none: a car's place isn't somewhere to go
  if (e.lat != null && e.lng != null && (stay || trip || e.kind === 'meal')) {
    const geo = { '@type': 'GeoCoordinates', 'latitude': e.lat, 'longitude': e.lng }
    // Named as the page names it: the point can be the town's, not the exact gate
    const place = { '@type': 'Place', ...(e.meetingPoint ? { name: e.meetingPoint } : {}), geo }
    if (stay) node.geo = geo
    else if (trip) node.itinerary = place
    else if (node.offers) (node.offers as Ld).availableAtOrFrom = place
    else node.availableChannel = { '@type': 'ServiceChannel', 'serviceLocation': place }
  }
  const crumbs = stay
    ? [{ name: 'Stays', path: '/stays' }, { name: e.name, path: `/experiences/${e.slug}` }]
    : [...(e.ownProduct ? [] : [{ name: e.partnerName, path: `/partners/${e.partnerSlug}` }]), { name: e.name, path: `/experiences/${e.slug}` }]
  return [node, faqLd(faqs), breadcrumbLd(site, crumbs)].filter(Boolean) as Ld[]
}

export function partnerLd(site: GeoSite, p: { slug: string, name: string, products: { slug: string, name: string }[], checks?: LdCheck[] }): Ld[] {
  const credentials = credentialsLd(p.checks)
  return [{
    '@type': 'LocalBusiness',
    'name': p.name,
    'url': partnerUrl(site, p.slug),
    ...(credentials.length ? { hasCredential: credentials } : {}),
    'areaServed': { '@type': 'Place', 'name': 'Senchi and the Volta, Ghana' },
    'makesOffer': p.products.map(x => ({ '@type': 'Offer', 'itemOffered': { '@type': 'Service', 'name': x.name, 'url': experienceUrl(site, x.slug) } }))
  }, breadcrumbLd(site, [{ name: p.name, path: `/partners/${p.slug}` }])]
}

/**
 * A place's page on the guide (#1128, D515): a trip, with the area it is in
 * and never where in it. What can be booked names its own page, which has the
 * price; nothing here offers what can't be.
 */
export function guideLd(site: GeoSite, p: { slug: string, title: string, lead: string, story: string, town: string | null, area: { slug: string, name: string }, book: string | null }): Ld[] {
  return [{
    '@type': 'TouristTrip',
    'name': p.title,
    'url': guideUrl(site, p.slug),
    'description': p.lead,
    'provider': { '@id': `${url(site, '/')}#agency` },
    // A town's name or the area's: no point on a map
    'itinerary': { '@type': 'Place', 'name': p.town ? `Near ${p.town}` : p.area.name, 'address': { '@type': 'PostalAddress', ...(p.town ? { addressLocality: p.town } : {}), 'addressCountry': 'GH' } },
    ...(p.book ? { subjectOf: { '@type': 'WebPage', 'url': experienceUrl(site, p.book) } } : {})
  }, breadcrumbLd(site, [{ name: p.area.name, path: `/guide/in/${p.area.slug}` }, { name: p.title, path: `/guide/${p.slug}` }])]
}
/** An area's guide: its places in order */
export function guideAreaLd(site: GeoSite, a: { slug: string, name: string, places: Array<{ slug: string, title: string }> }, description: string): Ld[] {
  return [
    ...(a.places.length ? [{ '@type': 'ItemList', 'name': `The guide: ${a.name}`, description, 'numberOfItems': a.places.length, 'itemListElement': a.places.map((p, i) => ({ '@type': 'ListItem', 'position': i + 1, 'url': guideUrl(site, p.slug), 'name': p.title })) }] : []),
    breadcrumbLd(site, [{ name: a.name, path: `/guide/in/${a.slug}` }])
  ]
}

/** One `<script type="application/ld+json">` for a page; `<` escaped so text can never close the tag */
export function ldScript(nodes: Ld[]): { type: string, innerHTML: string }[] {
  if (!nodes.length) return []
  return [{ type: 'application/ld+json', innerHTML: JSON.stringify({ '@context': 'https://schema.org', '@graph': nodes }).replace(/</g, '\\u003c') }]
}
