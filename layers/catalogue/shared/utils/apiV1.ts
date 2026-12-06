/**
 * The public read API, version 1 (#118, D34, D55): what agents, partners and
 * other sites can read about Senchi, and its OpenAPI 3.1 description.
 *
 * Every response is built here from an explicit list of fields, so nothing
 * new on a record (a net rate, a draft flag, a contact) can leak out by
 * being added to the database. Prices are guest prices in pesewas (GH₵ ×
 * 100) from the pricing engine; there are no net rates, markups, drafts,
 * placeholder partners or guest details anywhere in v1.
 */

export const API_V1_VERSION = '1.0.0'

const toUrl = (origin: string, path: string) => `${origin.replace(/\/+$/, '')}${path}`

export interface V1Photo { src: string, alt: string, credit?: string }

/** A list entry for an occasion */
export function v1ThemeSummary(t: { slug: string, name: string, status: string, tagline: string | null, summary: string | null }, origin: string) {
  return {
    slug: t.slug,
    name: t.name,
    status: t.status === 'bookable' ? 'bookable' : 'coming_soon',
    tagline: t.tagline,
    summary: t.summary,
    url: toUrl(origin, `/${t.slug}`)
  }
}

interface ThemeDetailIn {
  slug: string
  name: string
  status: string
  bookingMode: string
  groupSize?: { min?: number, max?: number } | null
  policy: { name: string, depositPercent: number, wording: Record<string, string> } | null
  bundle: Array<{ product: string, label: string, kind: string | null, partnerName: string | null, partnerSlug: string | null, guestPricePesewas: number | null, priceBasis: string | null, durationMinutes: number | null }>
  content?: { tagline?: string, summary?: string, intro?: string, faqs?: Array<{ q: string, a: string }> } | null
}

/** One occasion: its wording, policy and suggested stops with guest prices */
export function v1ThemeDetail(t: ThemeDetailIn, origin: string) {
  return {
    ...v1ThemeSummary({ slug: t.slug, name: t.name, status: t.status, tagline: t.content?.tagline ?? null, summary: t.content?.summary ?? null }, origin),
    intro: t.content?.intro ?? null,
    groupSize: t.groupSize ? { min: t.groupSize.min ?? null, max: t.groupSize.max ?? null } : null,
    policy: t.policy
      ? { name: t.policy.name, depositPercent: t.policy.depositPercent, payment: t.policy.wording?.payment ?? null, cancellation: t.policy.wording?.cancellation ?? null, exception: t.policy.wording?.exception ?? null, weather: t.policy.wording?.weather ?? null }
      : null,
    stops: t.bundle.map(b => ({
      product: b.product,
      label: b.label,
      kind: b.kind,
      // A stop whose product isn't published yet shows its label only
      published: b.guestPricePesewas != null || b.partnerName != null,
      partner: b.partnerSlug ? { slug: b.partnerSlug, name: b.partnerName } : null,
      guestPricePesewas: b.guestPricePesewas,
      priceBasis: b.priceBasis,
      durationMinutes: b.durationMinutes,
      url: b.partnerName ? toUrl(origin, `/experiences/${b.product}`) : null
    })),
    faqs: (Array.isArray(t.content?.faqs) ? t.content.faqs : []).filter(f => f && typeof f.q === 'string' && typeof f.a === 'string').map(f => ({ question: f.q, answer: f.a })),
    planUrl: toUrl(origin, `/plan/${t.slug}`)
  }
}

interface ExperienceIn {
  slug: string
  name: string
  kind?: string | null
  description?: string | null
  partnerName: string
  partnerSlug: string
  guestPricePesewas: number | null
  priceBasis: string
  durationMinutes: number | null
  minGuests: number
  maxGuests: number | null
  minNights?: number | null
  noticeHours?: number | null
  bookingMode: string
  included: string[]
  excluded: string[]
  photos: V1Photo[]
  meetingPoint?: string | null
}

/** A published product (an experience, meal, day pass, night's stay…) */
export function v1Experience(e: ExperienceIn, origin: string) {
  const stay = e.kind === 'stay_night'
  return {
    slug: e.slug,
    name: e.name,
    kind: e.kind ?? 'experience',
    description: e.description ?? null,
    partner: { slug: e.partnerSlug, name: e.partnerName, url: toUrl(origin, `/partners/${e.partnerSlug}`) },
    guestPricePesewas: e.guestPricePesewas,
    currency: 'GHS',
    priceBasis: e.priceBasis,
    durationMinutes: e.durationMinutes,
    minGuests: e.minGuests,
    maxGuests: e.maxGuests,
    ...(stay ? { minNights: e.minNights ?? 1 } : {}),
    noticeHours: e.noticeHours ?? null,
    bookingMode: e.bookingMode,
    included: e.included ?? [],
    excluded: e.excluded ?? [],
    meetingPoint: e.meetingPoint ?? null,
    photos: (e.photos ?? []).map(p => ({ src: p.src, alt: p.alt, ...(p.credit ? { credit: p.credit } : {}) })),
    // The one address search engines get (D49); stays answer at /stays/<slug> too
    url: toUrl(origin, `/experiences/${e.slug}`)
  }
}

interface ScheduleIn {
  rules: Array<{ daysOfWeek: number[], startTimes: string[], from: string, until: string | null, minNights?: number, places?: number }>
  closedDates: string[]
}
interface TrustIn { triedIn?: string | null, licence?: string | null, licenceUntil?: string | null, insuranceUntil?: string | null }

/** One product with when it runs and what's on file about who runs it */
export function v1ExperienceDetail(e: ExperienceIn & { schedule?: ScheduleIn, trust?: TrustIn | null }, origin: string) {
  return {
    ...v1Experience(e, origin),
    schedule: e.schedule
      ? {
          rules: e.schedule.rules.map(r => ({ daysOfWeek: r.daysOfWeek, startTimes: r.startTimes, from: r.from, until: r.until, ...(r.minNights ? { minNights: r.minNights } : {}), ...(r.places != null ? { places: r.places } : {}) })),
          closedDates: e.schedule.closedDates
        }
      : null,
    // Facts on file only (#194), field by field
    trust: e.trust
      ? { triedIn: e.trust.triedIn ?? null, licence: e.trust.licence ?? null, licenceUntil: e.trust.licenceUntil ?? null, insuranceUntil: e.trust.insuranceUntil ?? null }
      : null
  }
}

export function v1Partner(p: { slug: string, name: string, partnerType: string | null }, origin: string) {
  return { slug: p.slug, name: p.name, type: p.partnerType, url: toUrl(origin, `/partners/${p.slug}`) }
}

/** One day's availability for a product and a group, from the quote engine */
export function v1AvailabilityDay(line: { date: string, availability: string, startTimes: string[], amountPesewas: number | null, units: number | null, unitLabel: string, note: string | null, minNights: number | null }) {
  return {
    date: line.date,
    availability: line.availability,
    startTimes: line.startTimes,
    amountPesewas: line.amountPesewas,
    units: line.units,
    unitLabel: line.unitLabel,
    note: line.note,
    ...(line.minNights ? { minNights: line.minNights } : {})
  }
}

/* ---------- OpenAPI 3.1 ---------- */

const str = { type: 'string' }
const strN = { type: ['string', 'null'] }
const int = { type: 'integer' }
const intN = { type: ['integer', 'null'] }
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (schema: unknown, description: string) => ({ description, content: { 'application/json': { schema } } })
const notFound = { $ref: '#/components/responses/NotFound' }
const tooMany = { $ref: '#/components/responses/TooManyRequests' }
const slugParam = (what: string) => ({ name: 'slug', in: 'path', required: true, description: `The ${what}'s slug`, schema: { type: 'string', pattern: '^[a-z0-9-]{2,60}$' } })

/** The paths v1 serves; tests check each has a route file */
export const V1_PATHS = ['/themes', '/themes/{slug}', '/experiences', '/experiences/{slug}', '/partners', '/partners/{slug}', '/availability'] as const

export function openApiSpec(origin: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Senchi Experiences public API',
      version: API_V1_VERSION,
      summary: 'Occasions, experiences, stays, partners and availability at Senchi and the Volta, Ghana.',
      description: 'Read-only and free to use. Prices are guest prices in pesewas (Ghana cedis × 100), in GHS, set by Senchi\'s pricing engine. Nothing here is a booking or a hold: to book, send the guest to the page in `url` or `planUrl`. Each address may make 120 requests a minute; past that the API answers 429 with Retry-After. No net rates, drafts or guest details are ever returned.',
      contact: { name: 'Senchi Experiences', url: origin }
    },
    servers: [{ url: toUrl(origin, '/api/v1') }],
    externalDocs: { description: 'The same catalogue for language models', url: toUrl(origin, '/llms.txt') },
    paths: {
      '/themes': {
        get: { operationId: 'listThemes', summary: 'Occasions', description: 'Every occasion that is bookable or coming soon.', responses: { 200: json({ type: 'object', properties: { themes: { type: 'array', items: ref('ThemeSummary') } }, required: ['themes'] }, 'The occasions'), 429: tooMany } }
      },
      '/themes/{slug}': {
        get: { operationId: 'getTheme', summary: 'One occasion', description: 'Its wording, cancellation policy, suggested stops with guest prices, and questions and answers.', parameters: [slugParam('occasion')], responses: { 200: json(ref('Theme'), 'The occasion'), 404: notFound, 429: tooMany } }
      },
      '/experiences': {
        get: {
          operationId: 'listExperiences',
          summary: 'Published experiences and stays',
          parameters: [{ name: 'kind', in: 'query', required: false, description: 'Only this kind', schema: { type: 'string', enum: ['experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on'] } }],
          responses: { 200: json({ type: 'object', properties: { experiences: { type: 'array', items: ref('Experience') } }, required: ['experiences'] }, 'The published products'), 400: { $ref: '#/components/responses/BadRequest' }, 429: tooMany }
        }
      },
      '/experiences/{slug}': {
        get: { operationId: 'getExperience', summary: 'One experience or stay', description: 'With when it runs (days, start times, closed dates in the next 90 days) and what is on file about who runs it.', parameters: [slugParam('experience')], responses: { 200: json(ref('ExperienceDetail'), 'The product'), 404: notFound, 429: tooMany } }
      },
      '/partners': {
        get: { operationId: 'listPartners', summary: 'Partners with something published', responses: { 200: json({ type: 'object', properties: { partners: { type: 'array', items: ref('Partner') } }, required: ['partners'] }, 'The partners'), 429: tooMany } }
      },
      '/partners/{slug}': {
        get: { operationId: 'getPartner', summary: 'One partner and its published products', parameters: [slugParam('partner')], responses: { 200: json({ allOf: [ref('Partner'), { type: 'object', properties: { experiences: { type: 'array', items: ref('Experience') } }, required: ['experiences'] }] }, 'The partner'), 404: notFound, 429: tooMany } }
      },
      '/availability': {
        get: {
          operationId: 'getAvailability',
          summary: 'Availability and price for a group',
          description: 'Day by day for up to 14 days from `date`: whether the product is open, the start times, and the price for the group (and nights, for a stay) from the quote engine. Not a hold: places are only held at checkout.',
          parameters: [
            { name: 'product', in: 'query', required: true, description: 'The experience or stay slug', schema: { type: 'string', pattern: '^[a-z0-9-]{2,60}$' } },
            { name: 'date', in: 'query', required: true, description: 'First day, YYYY-MM-DD (Ghana time), from today up to 18 months ahead', schema: { type: 'string', format: 'date' } },
            { name: 'days', in: 'query', required: false, description: 'How many days, 1 to 14', schema: { type: 'integer', minimum: 1, maximum: 14, default: 1 } },
            { name: 'guests', in: 'query', required: false, description: 'Group size, 1 to 200', schema: { type: 'integer', minimum: 1, maximum: 200, default: 2 } },
            { name: 'nights', in: 'query', required: false, description: 'Stays only: nights from each day, 1 to 14', schema: { type: 'integer', minimum: 1, maximum: 14, default: 1 } }
          ],
          responses: { 200: json(ref('Availability'), 'Day by day'), 400: { $ref: '#/components/responses/BadRequest' }, 404: notFound, 429: tooMany }
        }
      }
    },
    components: {
      schemas: {
        Money: { type: ['integer', 'null'], description: 'Guest price in pesewas (GH₵ × 100); null when not set yet' },
        Photo: { type: 'object', properties: { src: str, alt: str, credit: str }, required: ['src', 'alt'] },
        Partner: { type: 'object', properties: { slug: str, name: str, type: strN, url: str }, required: ['slug', 'name', 'url'] },
        ThemeSummary: { type: 'object', properties: { slug: str, name: str, status: { type: 'string', enum: ['bookable', 'coming_soon'] }, tagline: strN, summary: strN, url: str }, required: ['slug', 'name', 'status', 'url'] },
        Theme: {
          allOf: [ref('ThemeSummary'), {
            type: 'object',
            properties: {
              intro: strN,
              groupSize: { type: ['object', 'null'], properties: { min: intN, max: intN } },
              policy: { type: ['object', 'null'], description: 'The terms the occasion is sold under, as guests read them', properties: { name: str, depositPercent: int, payment: strN, cancellation: strN, exception: strN, weather: strN } },
              stops: { type: 'array', items: { type: 'object', properties: { product: str, label: str, kind: strN, published: { type: 'boolean' }, partner: { type: ['object', 'null'], properties: { slug: str, name: str } }, guestPricePesewas: ref('Money'), priceBasis: strN, durationMinutes: intN, url: strN }, required: ['product', 'label', 'published'] } },
              faqs: { type: 'array', items: { type: 'object', properties: { question: str, answer: str }, required: ['question', 'answer'] } },
              planUrl: str
            }
          }]
        },
        Experience: {
          type: 'object',
          properties: {
            slug: str, name: str,
            kind: { type: 'string', enum: ['experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on'] },
            description: strN,
            partner: { type: 'object', properties: { slug: str, name: str, url: str }, required: ['slug', 'name', 'url'] },
            guestPricePesewas: ref('Money'),
            currency: { type: 'string', const: 'GHS' },
            priceBasis: { type: 'string', description: 'per_person, group, car or night' },
            durationMinutes: intN, minGuests: int, maxGuests: intN,
            minNights: { type: 'integer', description: 'Stays only' },
            noticeHours: intN,
            bookingMode: { type: 'string', description: 'instant, on_request or quote' },
            included: { type: 'array', items: str }, excluded: { type: 'array', items: str },
            meetingPoint: strN,
            photos: { type: 'array', items: ref('Photo') },
            url: str
          },
          required: ['slug', 'name', 'kind', 'partner', 'guestPricePesewas', 'currency', 'priceBasis', 'minGuests', 'bookingMode', 'url']
        },
        ExperienceDetail: {
          allOf: [ref('Experience'), {
            type: 'object',
            properties: {
              schedule: { type: ['object', 'null'], properties: { rules: { type: 'array', items: { type: 'object', properties: { daysOfWeek: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: '0 is Sunday' }, startTimes: { type: 'array', items: str }, from: str, until: strN, minNights: int, places: int } } }, closedDates: { type: 'array', items: str } } },
              trust: {
                type: ['object', 'null'],
                description: 'What is on file about who runs it',
                properties: {
                  triedIn: { type: ['string', 'null'], description: 'The month Senchi tried it, YYYY-MM' },
                  licence: { type: ['string', 'null'], enum: ['valid', 'on_file', 'expired', null], description: 'Only for products that need a licence' },
                  licenceUntil: { type: ['string', 'null'], format: 'date' },
                  insuranceUntil: { type: ['string', 'null'], format: 'date' }
                }
              }
            }
          }]
        },
        AvailabilityDay: {
          type: 'object',
          properties: {
            date: str,
            availability: { type: 'string', enum: ['open', 'on_request', 'closed', 'full', 'too_short'], description: 'on_request: the partner confirms; too_short: a stay needs more nights from this day (see minNights)' },
            startTimes: { type: 'array', items: str },
            amountPesewas: ref('Money'),
            units: intN,
            unitLabel: str,
            note: strN,
            minNights: int
          },
          required: ['date', 'availability', 'startTimes', 'amountPesewas', 'unitLabel']
        },
        Availability: { type: 'object', properties: { product: str, guests: int, nights: int, currency: { type: 'string', const: 'GHS' }, days: { type: 'array', items: ref('AvailabilityDay') } }, required: ['product', 'guests', 'currency', 'days'] },
        Error: { type: 'object', properties: { statusCode: int, statusMessage: str }, required: ['statusCode', 'statusMessage'] }
      },
      responses: {
        NotFound: json(ref('Error'), 'Not found (or not published)'),
        BadRequest: json(ref('Error'), 'A parameter is missing or out of range'),
        TooManyRequests: { description: 'More than 120 requests a minute from this address', headers: { 'Retry-After': { schema: { type: 'integer' }, description: 'Seconds to wait' } }, content: { 'application/json': { schema: ref('Error') } } }
      }
    }
  }
}
