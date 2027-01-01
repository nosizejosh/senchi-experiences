/**
 * The public read API, version 1 (#118, D34, D55): what agents, partners and
 * other sites can read about Senchi, and its OpenAPI 3.1 description.
 *
 * Every response is built here from an explicit list of fields, so nothing
 * new on a record (a net rate, a draft flag, a contact) can leak out by
 * being added to the database. Prices are guest prices in pesewas (GH₵ ×
 * 100) from the pricing engine; there are no net rates, markups, drafts,
 * placeholder partners or guest details anywhere in v1.
 *
 * Version 1.1 (#119, D34, D85) adds the agent path: a quote, a booking that
 * holds its places for the hold time (System → Bookings), the page where the human agrees to the
 * terms and pays, and the booking's status by code and token. An agent only
 * ever sees the booking it made, never contact details back.
 */
import { occasionPath, planPath } from '../../../themes/shared/utils/occasionAddress'
import { photoAbsolute } from './photos'
import { CHECK_KIND_KEYS } from './trust'
import type { NightRateGroup, StayRates } from './stayRates'
import { gateLook, type GateView } from '../../../gates/shared/utils/gate'
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'
import { aheadWords, DEFAULT_BOOKING_WORDS, type BookingWords, earliestRule } from '../../../booking/shared/utils/bookingRules'

export const API_V1_VERSION = '1.10.0'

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
    url: toUrl(origin, occasionPath(t.slug))
  }
}

interface ThemeDetailIn {
  slug: string
  name: string
  status: string
  bookingMode: string
  groupSize?: { min?: number, max?: number } | null
  policy: { name: string, depositPercent: number, wording: Record<string, string> } | null
  bundle: Array<{ product: string, label: string, kind: string | null, partnerName: string | null, partnerSlug: string | null, guestPricePesewas: number | null, priceFrom?: boolean, priceBasis: string | null, durationMinutes: number | null }>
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
      priceFrom: !!b.priceFrom,
      priceBasis: b.priceBasis,
      durationMinutes: b.durationMinutes,
      url: b.partnerName ? toUrl(origin, `/experiences/${b.product}`) : null
    })),
    faqs: (Array.isArray(t.content?.faqs) ? t.content.faqs : []).filter(f => f && typeof f.q === 'string' && typeof f.a === 'string').map(f => ({ question: f.q, answer: f.a })),
    planUrl: toUrl(origin, planPath(t.slug))
  }
}

interface ExperienceIn {
  slug: string
  name: string
  kind?: string | null
  description?: string | null
  partnerName: string
  partnerSlug: string
  ownProduct?: boolean
  guestPricePesewas: number | null
  /** Weekend and peak nights cost more (#209): the price is the lowest */
  priceFrom?: boolean
  rates?: StayRates | null
  priceBasis: string
  durationMinutes: number | null
  minGuests: number
  maxGuests: number | null
  minNights?: number | null
  noticeHours?: number | null
  /** Stays: who may stay (#866) */
  adultsOnly?: boolean
  cots?: number | null
  bookingMode: string
  included: string[]
  excluded: string[]
  photos: V1Photo[]
  meetingPoint?: string | null
  /** Where it happens (#131, #540): decimal degrees, both or neither */
  lat?: number | null
  lng?: number | null
  /** Its gate and its link (#1307, D484), its own or its business's; null until somebody has pinned it */
  gate?: GateIn | null
  /** From guests who went, once enough have (#774, D464) */
  rating?: V1Rating | null
}

/** What v1 takes of a gate: the link, and what the page behind it draws */
export interface GateIn { path: string, view: Pick<GateView, 'pin' | 'photo' | 'look'> }
/** The gate as its link shows it to anyone while the product is on sale (#1359, D484): `meetingPoint` has the way there in words */
const v1Gate = (g: GateIn | null | undefined, origin: string) => g
  ? {
      url: toUrl(origin, g.path),
      pin: { lat: g.view.pin.lat, lng: g.view.pin.lng },
      photo: g.view.photo ? { src: photoAbsolute(g.view.photo.large, origin), alt: ['The gate', gateLook(g.view)].filter(Boolean).join('. ') } : null
    }
  : null

/** Only the average and the number, whatever else came with it: guests' words stay on the product's page */
interface V1Rating { average: number, count: number }
const v1Rating = (r: V1Rating | null | undefined) => r ? { average: r.average, count: r.count } : null

/** A stay's weekend and peak prices a night (#209); null with one price every night */
function v1NightRates(r: StayRates | null | undefined) {
  if (!r) return null
  // Only peak dates still to come: a run that has passed is no use to an assistant
  const today = new Date().toISOString().slice(0, 10)
  const dates = r.peakPricePesewas != null ? r.peakDates.filter(d => d.to >= today) : []
  if (r.weekendPricePesewas == null && !dates.length) return null
  return {
    weekend: r.weekendPricePesewas != null ? { nights: [...r.weekendNights], pricePesewas: r.weekendPricePesewas } : null,
    peak: dates.length ? { dates: dates.map(d => ({ from: d.from, to: d.to, name: d.name })), pricePesewas: r.peakPricePesewas!, minNights: r.peakMinNights } : null
  }
}

/** A published product (an experience, meal, day pass, night's stay…) */
export function v1Experience(e: ExperienceIn, origin: string) {
  const stay = e.kind === 'stay_night'
  return {
    slug: e.slug,
    name: e.name,
    kind: e.kind ?? 'experience',
    description: e.description ?? null,
    // A host's own product has no partner page: its address is the site's (#750)
    partner: { slug: e.partnerSlug, name: e.partnerName, url: toUrl(origin, e.ownProduct ? '/' : `/partners/${e.partnerSlug}`) },
    guestPricePesewas: e.guestPricePesewas,
    // A stay whose weekend or peak nights cost more (#209, 1.4.0): the price is then the lowest, and nightRates says what each night costs
    priceFrom: !!e.priceFrom,
    currency: 'GHS',
    priceBasis: e.priceBasis,
    durationMinutes: e.durationMinutes,
    minGuests: e.minGuests,
    maxGuests: e.maxGuests,
    ...(stay ? { minNights: e.minNights ?? 1, nightRates: v1NightRates(e.rates), adultsOnly: !!e.adultsOnly, cots: e.cots ?? null } : {}),
    noticeHours: e.noticeHours ?? null,
    bookingMode: e.bookingMode,
    included: e.included ?? [],
    excluded: e.excluded ?? [],
    meetingPoint: e.meetingPoint ?? null,
    // Where it happens, so assistants can sort by distance themselves (#540, D262); null where it isn't set
    place: e.lat != null && e.lng != null ? { lat: e.lat, lng: e.lng } : null,
    gate: v1Gate(e.gate, origin),
    photos: (e.photos ?? []).map(p => ({ src: photoAbsolute(p.src, origin), alt: p.alt, ...(p.credit ? { credit: p.credit } : {}) })),
    rating: v1Rating(e.rating),
    // The one address search engines get (D49); stays answer at /stays/<slug> too
    url: toUrl(origin, `/experiences/${e.slug}`)
  }
}

/** The place `near` meant (#1270, D469), under the same name in the answer: `from` stays free for where a guest starts. A spot sent as lat,lng comes back rounded to about a kilometre, named by the nearest town */
export const v1Near = (f: { name: string | null, region: string | null, lat: number, lng: number }) => ({ name: f.name, region: f.region, lat: f.lat, lng: f.lng })
/** By road from there, as the site shows it; null for something with no place */
export const v1Travel = (t: { minutes: number, km: number } | null) => t ? { minutes: t.minutes, km: t.km } : null

interface ScheduleIn {
  rules: Array<{ daysOfWeek: number[], startTimes: string[], from: string, until: string | null, minNights?: number, places?: number }>
  closedDates: string[]
}
interface TrustIn { triedOn?: string | null, triedIn?: string | null, checks?: Array<{ kind: string, line: string, until: string, issuer: string | null }>, licence?: string | null, licenceUntil?: string | null, insuranceUntil?: string | null }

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
    // Facts on file only (#194), field by field; the day tried and each check in date added by #136 (D166)
    trust: e.trust
      ? {
          triedIn: e.trust.triedIn ?? null,
          licence: e.trust.licence ?? null,
          licenceUntil: e.trust.licenceUntil ?? null,
          insuranceUntil: e.trust.insuranceUntil ?? null,
          triedOn: e.trust.triedOn ?? null,
          checks: (e.trust.checks ?? []).map(c => ({ kind: c.kind, text: c.line, until: c.until, issuer: c.issuer }))
        }
      : null
  }
}

export function v1Partner(p: { slug: string, name: string, partnerType: string | null, noPage?: boolean, rating?: V1Rating | null }, origin: string) {
  return { slug: p.slug, name: p.name, type: p.partnerType, rating: v1Rating(p.rating), url: toUrl(origin, p.noPage ? '/' : `/partners/${p.slug}`) }
}

interface TripIn {
  code: string
  title: string
  theme: string
  occasion: string | null
  date: string
  nights: number | null
  stops: string[]
  places: number
  left: number
  until: string
  state: string
  price: { perPersonPesewas: number | null, toConfirm: string[], hostPrices: boolean }
  organiser: { name: string, slug: string }
}
/** A group trip anyone can join (#1066, D416), as its organiser's page lists it: nothing about who is going, or where to meet */
export function v1Trip(t: TripIn, origin: string) {
  return {
    title: t.title,
    url: toUrl(origin, `/g/${t.code}`),
    occasion: { slug: t.theme, name: t.occasion ?? t.title, url: toUrl(origin, occasionPath(t.theme)) },
    date: t.date,
    nights: t.nights,
    stops: t.stops,
    organiser: { slug: t.organiser.slug, name: t.organiser.name, url: toUrl(origin, `/o/${t.organiser.slug}`) },
    status: t.state === 'full' ? 'full' : 'open',
    places: t.places,
    placesLeft: t.left,
    joinBy: t.until,
    perPersonPesewas: t.price.perPersonPesewas,
    currency: 'GHS',
    stopsToPrice: t.price.toConfirm.length,
    hostConfirms: t.price.hostPrices,
    priceComplete: t.price.perPersonPesewas != null && !t.price.toConfirm.length && !t.price.hostPrices
  }
}

/** A place on the guide that can be booked (#1128, D515): its story, and the product that is booked. One that can't be booked yet is never here */
export function v1GuidePlace(p: { slug: string, title: string, lead: string, kindName: string, town: string | null, area: string, howLong: string | null, product: string }, origin: string) {
  return {
    title: p.title,
    url: toUrl(origin, `/guide/${p.slug}`),
    summary: p.lead,
    kind: p.kindName,
    area: p.area,
    nearestTown: p.town,
    howLong: p.howLong,
    experience: { slug: p.product, url: toUrl(origin, `/experiences/${p.product}`) }
  }
}

/** One day's availability for a product and a group, from the quote engine */
export function v1AvailabilityDay(line: { date: string, availability: string, startTimes: string[], amountPesewas: number | null, units: number | null, unitLabel: string, note: string | null, minNights: number | null, nightRates?: NightRateGroup[], fullTimes?: string[], soldOut?: true }) {
  return {
    date: line.date,
    availability: line.availability,
    startTimes: line.startTimes,
    ...(line.fullTimes ? { fullTimes: line.fullTimes } : {}),
    ...(line.soldOut ? { soldOut: true } : {}),
    amountPesewas: line.amountPesewas,
    units: line.units,
    unitLabel: line.unitLabel,
    note: line.note,
    ...(line.nightRates ? { nightRates: line.nightRates } : {}),
    ...(line.minNights ? { minNights: line.minNights } : {})
  }
}

interface RefundTierIn { minDaysBefore: number, refundPercent: number }
interface QuoteLineIn { product: string, label: string, day: number, date: string, availability: string, startTimes: string[], units: number | null, unitLabel: string, unitPricePesewas: number | null, amountPesewas: number | null, note: string | null, minNights: number | null, nightRates?: NightRateGroup[], fullTimes?: string[], soldOut?: true }

/** A priced day (#119): the quote engine's lines and totals, the terms, and each stop's own terms */
export function v1Quote(q: {
  theme: string
  quote: { date: string, guests: number, nights: number, lines: QuoteLineIn[], totalPesewas: number | null, depositPesewas: number | null, balancePesewas: number | null, balanceDueDate: string | null, bookable: boolean }
  policy: { name: string, depositPercent: number, refundTiers: RefundTierIn[], wording?: Record<string, string> } | null
  ownTerms: Array<{ product: string, refundTiers: RefundTierIn[] }>
  needsQuote: boolean
  quoteAboveGuests: number
  /** The taxes in the total as guests may see them (#549, D215) */
  taxes?: TaxesOut | null
}, origin: string) {
  return {
    theme: q.theme,
    date: q.quote.date,
    guests: q.quote.guests,
    nights: q.quote.nights,
    currency: 'GHS',
    bookable: q.quote.bookable,
    // Asked for a quote from the host instead of paying now: a team day-out, or a group above its host's size (D81, #657, #674)
    needsQuote: q.needsQuote,
    quoteAboveGuests: q.quoteAboveGuests,
    lines: q.quote.lines.map(l => ({
      product: l.product,
      label: l.label,
      day: l.day,
      date: l.date,
      availability: l.availability,
      startTimes: l.startTimes,
      ...(l.fullTimes ? { fullTimes: l.fullTimes } : {}),
      ...(l.soldOut ? { soldOut: true } : {}),
      units: l.units,
      unitLabel: l.unitLabel,
      unitPricePesewas: l.unitPricePesewas,
      amountPesewas: l.amountPesewas,
      note: l.note,
      ...(l.nightRates ? { nightRates: l.nightRates } : {}),
      ...(l.minNights ? { minNights: l.minNights } : {}),
      ownTerms: q.ownTerms.find(o => o.product === l.product)?.refundTiers.map(t => ({ minDaysBefore: t.minDaysBefore, refundPercent: t.refundPercent })) ?? null
    })),
    totalPesewas: q.quote.totalPesewas,
    depositPesewas: q.quote.depositPesewas,
    balancePesewas: q.quote.balancePesewas,
    balanceDueDate: q.quote.balanceDueDate,
    // What the total includes (#549, D215): prices include taxes; null when none are charged
    taxes: q.taxes ?? null,
    policy: q.policy
      ? { name: q.policy.name, depositPercent: q.policy.depositPercent, refundTiers: q.policy.refundTiers.map(t => ({ minDaysBefore: t.minDaysBefore, refundPercent: t.refundPercent })), cancellation: q.policy.wording?.cancellation ?? null }
      : null,
    planUrl: toUrl(origin, planPath(q.theme))
  }
}

/** The taxes in a total, as guests may see them (#549, D215): `more` when some aren't itemised */
interface TaxesOut { lines: Array<{ label: string, rateBp: number, amountPesewas: number }>, more: boolean }

interface BookingIn {
  code: string
  status: string
  cancelReason: string | null
  theme: string
  date: string
  nights: number | null
  guests: number
  totalPesewas: number | null
  depositPesewas: number | null
  balancePesewas: number | null
  balanceDueDate: string | null
  holdExpiresAt: Date | string | null
  quoteValidUntil: string | null
  termsAccepted: boolean
  paidPesewas: number
  refundedPesewas: number
  policy: { name: string, depositPercent: number, refundTiers: RefundTierIn[], summary: string | null } | null
  lines: Array<{ product: string, label: string, day: number, date: string, startTime: string | null, units: number | null, unitLabel: string | null, amountPesewas: number | null, status: string, refundTiers: RefundTierIn[] | null }>
  taxes?: TaxesOut | null
}

const iso = (d: Date | string | null) => d == null ? null : new Date(d).toISOString()

/**
 * A booking as its agent may see it (#119): amounts, terms, status and where
 * the human pays. Never the contact, payer or payment details.
 */
export function v1Booking(b: BookingIn, tokens: { page?: string, status: string }, origin: string, extra: { priceChanged?: boolean } = {}) {
  return {
    code: b.code,
    status: b.status,
    cancelReason: b.cancelReason,
    theme: b.theme,
    date: b.date,
    nights: b.nights,
    guests: b.guests,
    currency: 'GHS',
    totalPesewas: b.totalPesewas,
    depositPesewas: b.depositPesewas,
    balancePesewas: b.balancePesewas,
    balanceDueDate: b.balanceDueDate,
    taxes: b.taxes ?? null,
    holdExpiresAt: b.status === 'awaiting_payment' ? iso(b.holdExpiresAt) : null,
    quoteValidUntil: b.quoteValidUntil,
    termsAccepted: b.termsAccepted,
    paidPesewas: b.paidPesewas,
    refundedPesewas: b.refundedPesewas,
    policy: b.policy ? { name: b.policy.name, depositPercent: b.policy.depositPercent, refundTiers: b.policy.refundTiers.map(t => ({ minDaysBefore: t.minDaysBefore, refundPercent: t.refundPercent })), summary: b.policy.summary } : null,
    lines: b.lines.map(l => ({
      product: l.product, label: l.label, day: l.day, date: l.date, startTime: l.startTime,
      units: l.units, unitLabel: l.unitLabel, amountPesewas: l.amountPesewas, status: l.status,
      ownTerms: l.refundTiers ? l.refundTiers.map(t => ({ minDaysBefore: t.minDaysBefore, refundPercent: t.refundPercent })) : null
    })),
    // The person opens this, agrees to the terms and pays on Paystack's page. Given once, when the booking is made
    paymentUrl: tokens.page ? toUrl(origin, `/booking/${b.code}?token=${encodeURIComponent(tokens.page)}`) : null,
    // The agent keeps these: they read the status and nothing else
    statusUrl: toUrl(origin, `/api/v1/bookings/${b.code}?token=${encodeURIComponent(tokens.status)}`),
    token: tokens.status,
    ...(extra.priceChanged != null ? { priceChanged: extra.priceChanged } : {})
  }
}

/* ---------- OpenAPI 3.1 ---------- */

const str = { type: 'string' }
const strN = { type: ['string', 'null'] }
const int = { type: 'integer' }
const intN = { type: ['integer', 'null'] }
const ratingSchema = (from: string) => ({ type: ['object', 'null'], description: `${from} Null until enough have rated it. Added in 1.7.0`, properties: { average: { type: 'number', minimum: 1, maximum: 5, description: 'Out of 5, to one decimal' }, count: { type: 'integer', description: 'How many rated it' } }, required: ['average', 'count'] })
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (schema: unknown, description: string) => ({ description, content: { 'application/json': { schema } } })
const notFound = { $ref: '#/components/responses/NotFound' }
const tooMany = { $ref: '#/components/responses/TooManyRequests' }
const slugParam = (what: string) => ({ name: 'slug', in: 'path', required: true, description: `The ${what}'s slug`, schema: { type: 'string', pattern: '^[a-z0-9-]{2,60}$' } })

/** By road from a place (#1270, D469), on the lists; the MCP tools take theirs from here */
const nearParams = [
  { name: 'near', in: 'query', required: false, description: 'Count travel by road from here, nearest first: a town in Ghana by its whole name (accra, cape-coast, kotoka-airport) or lat,lng (5.6,-0.19). A spot is rounded to about a kilometre; never send somebody\'s exact address. Added in 1.8.0', schema: { type: 'string', maxLength: 80 } },
  { name: 'within_minutes', in: 'query', required: false, description: 'With near: only what is at most this many minutes away by road, one way. Things whose place we don\'t know are left out. Added in 1.8.0', schema: { type: 'integer', minimum: 5, maximum: 720 } }
]

/** The paths v1 serves; tests check each has a route file */
export const V1_PATHS = ['/themes', '/themes/{slug}', '/experiences', '/experiences/{slug}', '/stays', '/partners', '/partners/{slug}', '/trips', '/guide', '/availability', '/quotes', '/bookings', '/bookings/{code}'] as const

/** `w`: the numbers System → Bookings sets (#657), so agents read what the server does; today's defaults when not given */
export function openApiSpec(origin: string, brand: Pick<BrandNames, 'name'>, w: Omit<BookingWords, 'termsVersion'> = DEFAULT_BOOKING_WORDS) {
  return {
    openapi: '3.1.0',
    info: {
      title: `${brand.name} public API`,
      version: API_V1_VERSION,
      summary: 'Occasions, experiences, stays, partners and availability at Senchi and the Volta, Ghana.',
      description: `Free to use, no key. Prices are guest prices in pesewas (Ghana cedis × 100), in GHS, set by our pricing engine; a request never sets an amount. To book for a person: price the day with POST /quotes, then POST /bookings with an Idempotency-Key header, the person's name and phone or email, and your own name in \`agent\`. That holds the places for ${w.holdMinutes} minutes and answers \`paymentUrl\`: send it to the person, who agrees to the terms and pays there (you never take payment or agree for them). Read the booking with GET /bookings/{code} and the \`token\` you were given. Each address may make 120 requests a minute (10 bookings); past that the API answers 429 with Retry-After. No net rates, drafts or other guests' details are ever returned, and a booking never echoes its contact details.`,
      contact: { name: brand.name, url: origin }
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
          parameters: [{ name: 'kind', in: 'query', required: false, description: 'Only this kind', schema: { type: 'string', enum: ['experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on'] } }, ...nearParams],
          responses: { 200: json({ type: 'object', properties: { near: ref('NearPlace'), experiences: { type: 'array', items: ref('Experience') } }, required: ['experiences'] }, 'The published products'), 400: { $ref: '#/components/responses/BadRequest' }, 429: tooMany }
        }
      },
      '/experiences/{slug}': {
        get: { operationId: 'getExperience', summary: 'One experience or stay', description: `With when it runs (days, start times, closed dates in the next ${w.listDays} days) and what is on file about who runs it.`, parameters: [slugParam('experience')], responses: { 200: json(ref('ExperienceDetail'), 'The product'), 404: notFound, 429: tooMany } }
      },
      '/stays': {
        get: {
          operationId: 'listStays',
          summary: 'Published stays, by travel time from a place',
          description: 'Every published stay. With `near`, nearest first by road, each with its `travel`; with `within_minutes` too, only those that close. `guestPricePesewas` is the lowest price a night: ask GET /availability for a group\'s price on its dates. Added in 1.8.0.',
          parameters: nearParams,
          responses: { 200: json({ type: 'object', properties: { near: ref('NearPlace'), stays: { type: 'array', items: ref('Experience') } }, required: ['stays'] }, 'The stays'), 400: { $ref: '#/components/responses/BadRequest' }, 429: tooMany }
        }
      },
      '/partners': {
        get: { operationId: 'listPartners', summary: 'Partners with something published', responses: { 200: json({ type: 'object', properties: { partners: { type: 'array', items: ref('Partner') } }, required: ['partners'] }, 'The partners'), 429: tooMany } }
      },
      '/partners/{slug}': {
        get: { operationId: 'getPartner', summary: 'One partner and its published products', parameters: [slugParam('partner')], responses: { 200: json({ allOf: [ref('Partner'), { type: 'object', properties: { experiences: { type: 'array', items: ref('Experience') } }, required: ['experiences'] }] }, 'The partner'), 404: notFound, 429: tooMany } }
      },
      '/trips': {
        get: { operationId: 'listTrips', summary: 'Group trips anyone can join', description: 'Trips run by tour organisers we have spoken to and whose ID we have seen, soonest first, at most 50. A person joins from the trip\'s `url` with their first name and a code to their phone. Joining costs nothing: each person pays their own share on the site once the organiser books. There is no way to join through this API. Empty when none is open. Added in 1.7.0.', responses: { 200: json({ type: 'object', properties: { trips: { type: 'array', items: ref('Trip') } }, required: ['trips'] }, 'The trips'), 429: tooMany } }
      },
      '/guide': {
        get: { operationId: 'listGuide', summary: 'The guide\'s places that can be booked', description: 'Things to do with their story, as the guide\'s pages tell it. Only those that can be booked now: read and price each by its `experience`. Empty while the guide is off. Added in 1.9.0.', responses: { 200: json({ type: 'object', properties: { places: { type: 'array', items: ref('GuidePlace') } }, required: ['places'] }, 'The places'), 429: tooMany } }
      },
      '/availability': {
        get: {
          operationId: 'getAvailability',
          summary: 'Availability and price for a group',
          description: 'Day by day for up to 14 days from `date`: whether the product is open, the start times, and the price for the group (and nights, for a stay) from the quote engine. Not a hold: places are only held at checkout.',
          parameters: [
            { name: 'product', in: 'query', required: true, description: 'The experience or stay slug', schema: { type: 'string', pattern: '^[a-z0-9-]{2,60}$' } },
            { name: 'date', in: 'query', required: true, description: `First day, YYYY-MM-DD (Ghana time), from ${earliestRule(w)} up to ${aheadWords(w.horizonDays)} ahead`, schema: { type: 'string', format: 'date' } },
            { name: 'days', in: 'query', required: false, description: 'How many days, 1 to 14', schema: { type: 'integer', minimum: 1, maximum: 14, default: 1 } },
            { name: 'guests', in: 'query', required: false, description: 'Group size, 1 to 200', schema: { type: 'integer', minimum: 1, maximum: 200, default: 2 } },
            { name: 'nights', in: 'query', required: false, description: 'Stays only: nights from each day, 1 to 14', schema: { type: 'integer', minimum: 1, maximum: 14, default: 1 } }
          ],
          responses: { 200: json(ref('Availability'), 'Day by day'), 400: { $ref: '#/components/responses/BadRequest' }, 404: notFound, 429: tooMany }
        }
      },
      '/quotes': {
        post: {
          operationId: 'quoteDay',
          summary: 'Price a day or a stay for a group',
          description: `Prices an occasion's day (or your own stops) for a group on a date, with the deposit, the balance and its date, and the cancellation terms. Nothing is held. \`needsQuote: true\` means the host prices it instead (a team day-out, or a group larger than its host takes without pricing it first: usually more than ${w.quoteAboveGuests} guests, and \`quoteAboveGuests\` in the answer is this day's host's own number): booking it sends the request.`,
          requestBody: { required: true, content: { 'application/json': { schema: ref('QuoteRequest') } } },
          responses: { 200: json(ref('Quote'), 'The priced day'), 400: { $ref: '#/components/responses/BadRequest' }, 404: notFound, 429: tooMany }
        }
      },
      '/bookings': {
        post: {
          operationId: 'createBooking',
          summary: 'Book a day for a person and get the link they pay with',
          description: `Prices the day again on the server and, when it can be paid now, holds its places for ${w.holdMinutes} minutes (\`holdExpiresAt\`). Send \`paymentUrl\` to the person: they agree to the terms and pay there; an unpaid hold lets go after ${w.holdMinutes} minutes. A day that needs a quote is sent to the host (\`status: requested\`) and the same link shows the quote when it comes. Send the same Idempotency-Key to retry safely (keys are yours: another agent's key never meets yours): the same request answers 200 with the same booking; the same key with a different request is 409. \`paymentUrl\` comes only in this answer. Keep \`token\`: it reads the booking back and nothing else. The person must tick the terms on the payment page before paying; until they do, \`termsAccepted\` is false.`,
          parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, description: 'One per booking you make, 8 to 100 letters, digits, - _ : or .', schema: { type: 'string', pattern: '^[A-Za-z0-9_:.-]{8,100}$' } }],
          requestBody: { required: true, content: { 'application/json': { schema: ref('BookingRequest') } } },
          responses: {
            200: json(ref('Booking'), 'The booking this key already made'),
            201: json(ref('Booking'), 'Booked: send paymentUrl to the person'),
            400: json(ref('Error'), 'No Idempotency-Key header, no agent name, no way to reach the person, or the day isn\'t understood'),
            403: json(ref('Error'), 'Booking isn\'t open yet'),
            404: notFound,
            409: json(ref('Error'), `Part of the day can't be booked (closed, full, just filled up), the key was used with a different request, or this person already has ${w.holdsPerContact} ${w.holdsPerContact === 1 ? 'booking' : 'bookings'} waiting to be paid for a stop (data.heldCap names them: pay one or let it go first)`),
            429: tooMany
          }
        }
      },
      '/bookings/{code}': {
        get: {
          operationId: 'getBooking',
          summary: 'A booking\'s status',
          description: 'Status, amounts paid, each stop and the terms, for the booking you made. Statuses: requested and quoted (the host prices it), awaiting_payment (held, waiting for the person to pay), awaiting_partner (paid; a partner confirms), confirmed (deposit paid), balance_due, paid, completed, and cancelled, refunded or expired (ended).',
          parameters: [
            { name: 'code', in: 'path', required: true, description: 'The booking code, like SNCH-7KQ2MD', schema: { type: 'string', pattern: '^[A-Za-z]{2,6}-[A-Za-z0-9]{6}$' } },
            { name: 'token', in: 'query', required: true, description: 'The token the booking was made with', schema: { type: 'string' } }
          ],
          responses: { 200: json(ref('Booking'), 'The booking'), 404: notFound, 429: tooMany }
        }
      }
    },
    components: {
      schemas: {
        Money: { type: ['integer', 'null'], description: 'Guest price in pesewas (GH₵ × 100); null when not set yet' },
        Photo: { type: 'object', properties: { src: str, alt: str, credit: str }, required: ['src', 'alt'] },
        NearPlace: { type: 'object', description: 'Only when near was sent: the place it meant, which travel is counted from. For a town, its name and region: check they are the ones the person means. For lat,lng, the nearest town to the spot, which can be some way off (say "near"), or null when there is none. Added in 1.8.0', properties: { name: strN, region: strN, lat: { type: 'number' }, lng: { type: 'number' } }, required: ['name', 'region', 'lat', 'lng'] },
        Partner: { type: 'object', properties: { slug: str, name: str, type: strN, rating: ratingSchema('From its products that show a rating of their own.'), url: str }, required: ['slug', 'name', 'url'] },
        Trip: {
          type: 'object',
          description: 'A group trip with places to take. Added in 1.7.0',
          properties: {
            title: str, url: str,
            occasion: { type: 'object', properties: { slug: str, name: str, url: str }, required: ['slug', 'name', 'url'] },
            date: { type: 'string', format: 'date' }, nights: intN,
            stops: { type: 'array', items: str, description: 'The main stops, in order' },
            organiser: { type: 'object', properties: { slug: str, name: str, url: str }, required: ['slug', 'name', 'url'] },
            status: { type: 'string', enum: ['open', 'full'], description: 'full: if someone drops out before joinBy, their place opens again' },
            places: int, placesLeft: int,
            joinBy: { type: 'string', format: 'date', description: 'The last day to join' },
            perPersonPesewas: { type: ['integer', 'null'], description: 'About what each person pays with every place taken, in pesewas (GH₵ × 100); it can be more with fewer people. When stopsToPrice is above 0 it covers only the stops priced so far; when hostConfirms is true the host confirms it first. Say so to the person' },
            currency: { type: 'string', const: 'GHS' },
            stopsToPrice: { type: 'integer', description: 'Stops with no price yet' },
            hostConfirms: { type: 'boolean', description: 'The group is large enough that its host confirms the price first' },
            priceComplete: { type: 'boolean', description: 'True when every stop is priced and nobody has to confirm it' }
          },
          required: ['title', 'url', 'occasion', 'date', 'nights', 'stops', 'organiser', 'status', 'places', 'placesLeft', 'joinBy', 'perPersonPesewas', 'currency', 'stopsToPrice', 'hostConfirms', 'priceComplete']
        },
        GuidePlace: {
          type: 'object',
          description: 'A place on the guide that can be booked. Added in 1.9.0',
          properties: { title: str, url: str, summary: str, kind: str, area: str, nearestTown: strN, howLong: strN, experience: { type: 'object', properties: { slug: str, url: str }, required: ['slug', 'url'] } },
          required: ['title', 'url', 'summary', 'kind', 'area', 'nearestTown', 'howLong', 'experience']
        },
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
            priceFrom: { type: 'boolean', description: 'True for a stay whose weekend or peak nights cost more: guestPricePesewas is then the lowest price a night. Added in 1.4.0' },
            currency: { type: 'string', const: 'GHS' },
            priceBasis: { type: 'string', description: 'per_person, group, car or night' },
            durationMinutes: intN, minGuests: int, maxGuests: intN,
            minNights: { type: 'integer', description: 'Stays only' },
            nightRates: {
              type: ['object', 'null'],
              description: 'Stays only: weekend and peak prices a night; other nights cost guestPricePesewas. A night is the date it starts on. Null with one price. Added in 1.4.0',
              properties: {
                weekend: { type: ['object', 'null'], properties: { nights: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: '0 is Sunday' }, pricePesewas: int } },
                peak: { type: ['object', 'null'], properties: { dates: { type: 'array', items: { type: 'object', properties: { from: { type: 'string', format: 'date' }, to: { type: 'string', format: 'date' }, name: str } }, description: 'First and last night of each run, both included' }, pricePesewas: int, minNights: intN } }
              }
            },
            adultsOnly: { type: 'boolean', description: 'Stays only: true when it takes no children. Never suggest it for a group with children. Added in 1.6.0' },
            cots: { type: ['integer', 'null'], description: 'Stays only: cots it has, 0 for none, null when the host hasn\'t said. Added in 1.6.0' },
            noticeHours: intN,
            bookingMode: { type: 'string', description: 'instant, on_request or quote' },
            included: { type: 'array', items: str }, excluded: { type: 'array', items: str },
            meetingPoint: strN,
            travel: { type: ['object', 'null'], description: 'Only with near: by road, one way, an estimate on an ordinary day (say "about"). Null when we don\'t know its place, and for a transfer or an add-on, which isn\'t somewhere to go. Added in 1.8.0', properties: { minutes: { type: 'integer', description: 'Rounded to 5 under an hour and to 10 above; 0 is right there' }, km: int }, required: ['minutes', 'km'] },
            place: {
              type: ['object', 'null'],
              description: 'Where it happens, in decimal degrees (WGS 84); null where it isn\'t set. Some are a town-level point (the town, not the exact spot); the meetingPoint says where to go. Added in 1.3.0',
              properties: { lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 } },
              required: ['lat', 'lng']
            },
            gate: {
              type: ['object', 'null'],
              description: 'The gate guests go to, as the business, its host or a scout pinned it. Send people `url`: it needs no sign-in, tells them the way, and shows the gate as it is now, so don\'t keep the pin or the photo. Null until one is pinned, and for what comes to the guest (a transfer, an extra). Only while the product is on sale. Added in 1.10.0',
              properties: {
                url: { type: 'string', format: 'uri', description: 'The page with the way to the gate' },
                pin: { type: 'object', description: 'Decimal degrees (WGS 84): the gate itself, for a maps app', properties: { lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 } }, required: ['lat', 'lng'] },
                photo: { type: ['object', 'null'], description: 'The gate from the road', properties: { src: { type: 'string', format: 'uri' }, alt: str }, required: ['src', 'alt'] }
              },
              required: ['url', 'pin', 'photo']
            },
            photos: { type: 'array', items: ref('Photo') },
            rating: ratingSchema('From guests who booked it and went.'),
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
                  triedIn: { type: ['string', 'null'], description: 'The month our team tried it, YYYY-MM' },
                  licence: { type: ['string', 'null'], enum: ['valid', 'on_file', 'expired', null], description: 'Only for products that need a licence' },
                  licenceUntil: { type: ['string', 'null'], format: 'date' },
                  insuranceUntil: { type: ['string', 'null'], format: 'date' },
                  triedOn: { type: ['string', 'null'], format: 'date', description: 'The day our team tried it in person' },
                  checks: {
                    type: 'array',
                    description: 'The partner\'s licences, certificates and safety checks on file and in date, as a guest reads them',
                    items: { type: 'object', properties: { kind: { type: 'string', enum: [...CHECK_KIND_KEYS] }, text: str, until: { type: 'string', format: 'date' }, issuer: strN }, required: ['kind', 'text', 'until'] }
                  }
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
            startTimes: { type: 'array', items: str, description: 'The departures with room for the group; every departure when the day is full' },
            fullTimes: { type: 'array', items: str, description: 'Departures that day without room for the group, counting what is sold and held. Added in 1.5.0' },
            soldOut: { type: 'boolean', description: 'True when nothing is left that day for any group. Added in 1.5.0' },
            amountPesewas: ref('Money'),
            units: intN,
            unitLabel: str,
            note: strN,
            minNights: int,
            nightRates: ref('NightRates')
          },
          required: ['date', 'availability', 'startTimes', 'amountPesewas', 'unitLabel']
        },
        NightRates: { type: 'array', description: 'A stay\'s nights by rate, when they aren\'t all the weekday rate; with more than one, unitPricePesewas is null. Added in 1.4.0', items: { type: 'object', properties: { rate: { type: 'string', enum: ['weekday', 'weekend', 'peak'] }, nights: int, unitPricePesewas: int }, required: ['rate', 'nights', 'unitPricePesewas'] } },
        Availability: { type: 'object', properties: { product: str, guests: int, nights: int, currency: { type: 'string', const: 'GHS' }, days: { type: 'array', items: ref('AvailabilityDay') } }, required: ['product', 'guests', 'currency', 'days'] },
        RefundTier: { type: 'object', description: 'Cancelling at least minDaysBefore whole days before the first day refunds refundPercent of the stop', properties: { minDaysBefore: int, refundPercent: int }, required: ['minDaysBefore', 'refundPercent'] },
        QuoteRequest: {
          type: 'object',
          properties: {
            theme: { type: 'string', description: 'The occasion\'s slug (GET /themes)' },
            date: { type: 'string', format: 'date', description: 'First day, YYYY-MM-DD, Ghana time' },
            guests: { type: 'integer', minimum: 1, maximum: 200 },
            nights: { type: 'integer', minimum: 1, maximum: 30, description: 'For a stay' },
            stops: { type: 'array', maxItems: 12, description: 'Your own day instead of the occasion\'s: product slugs, or { product, day, guests } for a stop on another day of a trip or for part of the group', items: { oneOf: [str, { type: 'object', properties: { product: str, day: { type: 'integer', minimum: 0 }, guests: { type: 'integer', minimum: 1 } }, required: ['product'] }] } }
          },
          required: ['theme', 'date', 'guests']
        },
        Quote: {
          type: 'object',
          properties: {
            theme: str, date: str, guests: int, nights: int, currency: { type: 'string', const: 'GHS' },
            bookable: { type: 'boolean', description: 'No stop is closed or full on the date' },
            needsQuote: { type: 'boolean', description: 'The host prices it: booking sends the request' },
            quoteAboveGuests: { type: 'integer', description: 'The largest group this day\'s host takes without pricing it first; a larger one needs a quote. Added in 1.4.0' },
            lines: { type: 'array', items: { type: 'object', properties: { product: str, label: str, day: int, date: str, availability: { type: 'string', enum: ['open', 'on_request', 'closed', 'full', 'too_short'] }, startTimes: { type: 'array', items: str, description: 'With room for the group' }, fullTimes: { type: 'array', items: str, description: 'Without room for the group. Added in 1.5.0' }, soldOut: { type: 'boolean', description: 'Nothing left that day for any group. Added in 1.5.0' }, units: intN, unitLabel: str, unitPricePesewas: ref('Money'), amountPesewas: ref('Money'), note: strN, minNights: int, nightRates: ref('NightRates'), ownTerms: { type: ['array', 'null'], items: ref('RefundTier'), description: 'This stop\'s own cancellation terms; null when the policy\'s apply' } }, required: ['product', 'label', 'date', 'availability', 'amountPesewas'] } },
            totalPesewas: ref('Money'), depositPesewas: ref('Money'), balancePesewas: ref('Money'),
            balanceDueDate: { type: ['string', 'null'], format: 'date' },
            taxes: { type: ['object', 'null'], description: 'What the total includes (prices include taxes): each tax shown to guests, and more when some are not itemised. Null when none are charged', properties: { lines: { type: 'array', items: { type: 'object', properties: { label: str, rateBp: { type: 'integer', description: 'The rate in hundredths of a percent: 1500 is 15%' }, amountPesewas: int } } }, more: { type: 'boolean' } } },
            policy: { type: ['object', 'null'], properties: { name: str, depositPercent: int, refundTiers: { type: 'array', items: ref('RefundTier') }, cancellation: strN } },
            planUrl: str
          },
          required: ['theme', 'date', 'guests', 'currency', 'bookable', 'needsQuote', 'lines', 'totalPesewas', 'depositPesewas']
        },
        BookingRequest: {
          allOf: [ref('QuoteRequest'), {
            type: 'object',
            properties: {
              contact: { type: 'object', description: 'The person the booking is for: a name and a phone number or email. Stored with the booking, never returned', properties: { name: { type: 'string', maxLength: 80 }, phone: { type: 'string', maxLength: 24 }, email: { type: 'string', format: 'email' } }, required: ['name'] },
              agent: { type: 'object', description: 'Who is booking for them: your assistant\'s or product\'s name', properties: { name: { type: 'string', minLength: 2, maxLength: 60 } }, required: ['name'] },
              times: { type: 'object', additionalProperties: { type: 'string', pattern: '^\\d{2}:\\d{2}$' }, description: 'A start time per stop slug, HH:MM, from the quote\'s startTimes' },
              expectedTotalPesewas: { type: 'integer', description: 'The total you showed the person; the answer says priceChanged when it differs' }
            },
            required: ['contact', 'agent']
          }]
        },
        Booking: {
          type: 'object',
          properties: {
            code: str, status: { type: 'string', enum: ['requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed', 'cancelled', 'refunded', 'expired'] },
            cancelReason: strN, theme: str, date: str, nights: intN, guests: int, currency: { type: 'string', const: 'GHS' },
            totalPesewas: ref('Money'), depositPesewas: ref('Money'), balancePesewas: ref('Money'),
            balanceDueDate: { type: ['string', 'null'], format: 'date' },
taxes: { type: ['object', 'null'], description: 'What the total includes (prices include taxes): each tax shown to guests, and more when some are not itemised. Null when none are charged', properties: { lines: { type: 'array', items: { type: 'object', properties: { label: str, rateBp: { type: 'integer', description: 'The rate in hundredths of a percent: 1500 is 15%' }, amountPesewas: int } } }, more: { type: 'boolean' } } },
            holdExpiresAt: { type: ['string', 'null'], format: 'date-time', description: 'While awaiting payment: pay before this or the places are let go' },
            quoteValidUntil: { type: ['string', 'null'], format: 'date' },
            termsAccepted: { type: 'boolean', description: 'The person has agreed to the terms (they do so on the payment page)' },
            paidPesewas: int, refundedPesewas: int,
            policy: { type: ['object', 'null'], properties: { name: str, depositPercent: int, refundTiers: { type: 'array', items: ref('RefundTier') }, summary: strN } },
            lines: { type: 'array', items: { type: 'object', properties: { product: str, label: str, day: int, date: str, startTime: strN, units: intN, unitLabel: strN, amountPesewas: ref('Money'), status: str, ownTerms: { type: ['array', 'null'], items: ref('RefundTier') } }, required: ['product', 'label', 'date', 'status'] } },
            paymentUrl: { type: ['string', 'null'], description: 'Given once, when the booking is made (null on GET): send it to the person, who agrees to the terms and pays there. It is theirs; don\'t open it or agree for them' },
            statusUrl: str,
            token: { type: 'string', description: 'Keep it: GET /bookings/{code} needs it. It reads the status only' },
            priceChanged: { type: 'boolean', description: 'On create: the total differs from expectedTotalPesewas' }
          },
          required: ['code', 'status', 'date', 'guests', 'currency', 'lines', 'statusUrl', 'token']
        },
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
