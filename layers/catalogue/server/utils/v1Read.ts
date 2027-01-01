import { and, asc, eq, gte, lte, ne } from 'drizzle-orm'
import { z } from 'zod'
import { product, scheduleException, scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { addDaysIso, isIsoDate, quoteDay, type PriceBasis, type QuoteStop } from '../../shared/utils/quote'
import { v1AvailabilityDay, v1Experience, v1ExperienceDetail, v1Near, v1ThemeDetail, v1ThemeSummary, v1Travel } from '../../shared/utils/apiV1'
import { PUBLIC_SLUG } from './catalogue'
import { stayRatesOf } from '../../shared/utils/stayRates'
import { stayRateColumns } from './stayRateColumns'
import { bookingModeNow } from './instantPause'
import { loadGeoRecords } from './geoRecords'
import { asksNear, byRoad, readNear, type NearQuery } from './nearQuery'
import { ROAD_RULES } from '../../shared/utils/plannerRules'
import { builtinPlaces } from '../places/builtin'
import { NEAR_KINDS } from '../../shared/utils/nearYou'
import { readDepartures, readStaySpace } from '../../../booking/server/utils/staySpace'
import { takenByNight } from '../../../booking/shared/utils/staySpace'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { aheadWords, BOOKING_RULES, earliestBookable, latestBookable, tooSoonWords } from '../../../booking/shared/utils/bookingRules'

/**
 * What the public API's reads answer (#118, D55), shared by the /api/v1
 * routes and the MCP server's tools (#120, D152), so both follow one set of
 * rules. Each throws the same errors the API answers (400 with a sentence
 * saying what to send, 404 for unknown or unpublished). The routes add their
 * own cache headers; nothing here reads cookies.
 */

export const V1_KINDS = ['experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on'] as const

const notFound = (what = 'Not found') => createError({ statusCode: 404, statusMessage: what })

/** Every occasion that isn't hidden */
export async function v1Themes(origin: string) {
  const { themes } = await loadGeoRecords()
  return { themes: themes.map(t => v1ThemeSummary(t, origin)) }
}

/** One occasion, read from the site's own public theme API without cookies, so never a preview */
export async function v1ThemeBySlug(slug: string, origin: string) {
  if (!PUBLIC_SLUG.test(slug)) throw notFound('Occasion not found')
  const t = await $fetch<Parameters<typeof v1ThemeDetail>[0]>(`/api/themes/${slug}`).catch(() => null)
  if (!t) throw notFound('Occasion not found')
  return v1ThemeDetail(t, origin)
}

/**
 * Published products, by road from `near` when it is sent (#1270, D469): then
 * each has its `travel` and the answer names the place it meant, `near`. Without
 * `near`, the list is as it was.
 */
async function listed(q: NearQuery, origin: string, keep: (kind: string) => boolean) {
  const road = asksNear(q) ? await rulesNow(ROAD_RULES) : null
  const start = road && readNear(q, road)
  const experiences = (await loadGeoRecords()).experiences.filter(e => keep(e.kind ?? 'experience'))
  if (!road || !start) return { items: experiences.map(e => v1Experience(e, origin)) }
  // A car or a cake isn't somewhere to go (D262, as on the /near pages): with no travel it comes last, and a limit leaves it out
  const goTo = experiences.map(e => ({ e, ...(NEAR_KINDS.includes(e.kind ?? 'experience') ? { lat: e.lat, lng: e.lng } : {}) }))
  // Our own estimate, as on the /near pages, whoever is chosen for Home (D467): this is open to anyone and kept five minutes on the way, which a map company's price and terms don't allow, and nobody else hears what a caller sent
  const sorted = await byRoad<{ e: (typeof experiences)[number], lat?: number | null, lng?: number | null }>(goTo, start.within, to => builtinPlaces(road).roads(start.from, to))
  return { near: v1Near(start.from), items: sorted.map(x => ({ ...v1Experience(x.item.e, origin), travel: v1Travel(x.travel) })) }
}

/** Published stays, nearest first from `near` */
export async function v1Stays(q: NearQuery, origin: string) {
  const { items: stays, ...near } = await listed(q, origin, k => k === 'stay_night')
  return { ...near, stays }
}

/** Published products, optionally of one kind and by road from `near` */
export async function v1Experiences(q: NearQuery & { kind?: unknown }, origin: string) {
  const { kind } = q
  if (kind !== undefined && (typeof kind !== 'string' || !(V1_KINDS as readonly string[]).includes(kind))) {
    throw createError({ statusCode: 400, statusMessage: 'kind is one of experience, meal, day_pass, stay_night, transfer or add_on.' })
  }
  const { items: experiences, ...near } = await listed(q, origin, k => !kind || k === kind)
  return { ...near, experiences }
}

/** One published product with its schedule and trust; a draft is 404 */
export async function v1ExperienceBySlug(slug: string, origin: string) {
  if (!PUBLIC_SLUG.test(slug)) throw notFound()
  const e = await $fetch<Parameters<typeof v1ExperienceDetail>[0] & { draft?: boolean }>(`/api/experiences/${slug}`).catch(() => null)
  if (!e || e.draft) throw notFound()
  return v1ExperienceDetail(e, origin)
}

const availabilityQuery = z.object({
  product: z.string().regex(/^[a-z0-9-]{2,60}$/),
  date: z.string().refine(isIsoDate),
  days: z.coerce.number().int().min(1).max(14).default(1),
  guests: z.coerce.number().int().min(1).max(200).default(2),
  nights: z.coerce.number().int().min(1).max(14).optional()
})


/**
 * Day by day for up to 14 days: whether one published product is open for a
 * group, its start times and the group's price from the quote engine (D39).
 * Everything that sets an amount is read from the database; the query only
 * says which product, when and how many. Not a hold.
 */
export async function v1Availability(raw: unknown) {
  const parsed = availabilityQuery.safeParse(raw)
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give product (a slug) and date (YYYY-MM-DD); days 1 to 14, guests 1 to 200 and nights 1 to 14 are optional.' })
  const q = parsed.data

  // Ghana is UTC all year: today in Accra is today in UTC
  const today = new Date().toISOString().slice(0, 10)
  const ahead = await rulesNow(BOOKING_RULES)
  if (q.date < today) throw createError({ statusCode: 400, statusMessage: 'That date has passed.' })
  if (q.date < earliestBookable(ahead)) throw createError({ statusCode: 400, statusMessage: tooSoonWords(ahead) }) // #858, D350
  if (q.date > latestBookable(ahead)) throw createError({ statusCode: 400, statusMessage: `Availability opens up to ${aheadWords(ahead.horizonDays)} ahead.` })

  const db = getAdminDB()
  // The public pages show the oldest published product with a slug; answer for the same one
  const [p] = await db.select({
    id: product.id,
    slug: product.slug,
    name: product.name,
    priceBasis: product.priceBasis,
    guestPricePesewas: product.guestPricePesewas,
    tripPriced: product.tripPriced,
    minGuests: product.minGuests,
    maxGuests: product.maxGuests,
    minNights: product.minNights,
    ...stayRateColumns,
    bookingMode: bookingModeNow
  }).from(product).where(and(eq(product.slug, q.product), and(eq(product.status, 'published'), ne(product.inStay, 'only')))).orderBy(asc(product.createdAt)).limit(1)
  if (!p) throw notFound()

  const isStay = p.priceBasis === 'night'
  const nights = isStay ? (q.nights ?? 1) : undefined
  const lastDate = addDaysIso(q.date, q.days - 1 + (nights ?? 0))
  const [rules, exceptions] = await Promise.all([
    db.select().from(scheduleRule).where(eq(scheduleRule.productId, p.id)),
    db.select().from(scheduleException).where(and(eq(scheduleException.productId, p.id), gte(scheduleException.onDate, q.date), lte(scheduleException.onDate, lastDate)))
  ])
  // A stay's nights already sold, or taken by the rooms sharing its space, read as full (#274)
  const space = isStay ? await readStaySpace(db, [p.id], q.date, lastDate) : null
  // A departure's places already sold or held (#734)
  const free = isStay ? undefined : (await readDepartures(db, [p.id], q.date, lastDate)).get(p.id)
  const stop: QuoteStop = {
    product: p.slug,
    ...(space ? { taken: takenByNight(space, p.id, Array.from({ length: q.days + nights! }, (_, n) => addDaysIso(q.date, n))) } : {}),
    ...(free ? { free } : {}),
    label: p.name,
    priceBasis: p.priceBasis as PriceBasis,
    // A ride priced by the trip costs what its places come to (#1121): this has none, so it names no price
    guestPricePesewas: p.tripPriced ? null : p.guestPricePesewas,
    ...(p.tripPriced ? { priceNote: 'The price is for where it goes: plan it on our site' } : {}),
    minGuests: p.minGuests,
    maxGuests: p.maxGuests,
    minNights: p.minNights,
    rates: stayRatesOf(p),
    bookingMode: p.bookingMode,
    rules: rules.map(r => ({ daysOfWeek: r.daysOfWeek, startTimes: r.startTimes, capacityPerSlot: r.capacityPerSlot, validFrom: r.validFrom, validTo: r.validTo, minNights: r.minNights })),
    exceptions: exceptions.map(x => ({ onDate: x.onDate, closed: x.closed, capacity: x.capacity }))
  }

  const days = []
  for (let i = 0; i < q.days; i++) {
    const date = addDaysIso(q.date, i)
    const line = quoteDay([stop], { date, guests: q.guests, nights, depositPercent: 100 }).lines[0]!
    days.push(v1AvailabilityDay(line))
  }
  return { product: p.slug, guests: q.guests, ...(nights ? { nights } : {}), currency: 'GHS' as const, days }
}
