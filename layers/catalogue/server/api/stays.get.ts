import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm'
import { z } from 'zod'
import { organization, product, scheduleException, scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isIsoDate, quoteDay, type PriceBasis, type QuoteStop } from '../../shared/utils/quote'

/**
 * GET /api/stays?date=&nights=&guests= — public (#196, the Stays door).
 * Published stays for a first night, each priced for the nights and group by
 * the quote engine (D39), and the published experiences, meals and day passes
 * open on that first day ("fits your first day"). A stay is only free when
 * every one of its nights is (the worst night wins). Everything that sets an
 * amount comes from the database; no rates, markups, contacts or guest data.
 * Nothing is held. Rate-limited like the quote.
 */
const query = z.object({
  date: z.string().refine(isIsoDate, 'date must be YYYY-MM-DD'),
  nights: z.coerce.number().int().min(1).max(14).default(1),
  guests: z.coerce.number().int().min(1).max(200).default(2)
})

const DAY_MS = 86_400_000
const FITS = ['experience', 'meal', 'day_pass']

export default defineEventHandler(async (event) => {
  if (!allowRequest(`stays:${clientIp(event)}`, 60, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give a date (YYYY-MM-DD), 1 to 14 nights and 1 to 200 guests.' })
  const { date, nights, guests } = parsed.data
  const today = new Date().toISOString().slice(0, 10)
  const latest = new Date(Date.now() + 548 * DAY_MS).toISOString().slice(0, 10)
  if (date < today) throw createError({ statusCode: 400, statusMessage: 'That date has passed.' })
  if (date > latest) throw createError({ statusCode: 400, statusMessage: 'Plans open up to 18 months ahead.' })

  // Every night of the stay must be open, not just the first (a weekends-only chalet isn't free Sat to Mon)
  const nightsOf = Array.from({ length: nights }, (_, i) => new Date(Date.parse(`${date}T00:00:00Z`) + i * DAY_MS).toISOString().slice(0, 10))
  const lastNight = nightsOf.at(-1)!
  const db = getAdminDB()
  const rows = await db.select({
    id: product.id,
    slug: product.slug,
    kind: product.kind,
    name: product.name,
    priceBasis: product.priceBasis,
    guestPricePesewas: product.guestPricePesewas,
    minGuests: product.minGuests,
    maxGuests: product.maxGuests,
    bookingMode: product.bookingMode,
    photos: product.photos,
    partnerName: organization.name
  }).from(product)
    .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .where(and(eq(product.status, 'published'), inArray(product.kind, ['stay_night', ...FITS])))
    .orderBy(asc(product.createdAt))
  // The public pages show the oldest published product with a slug; use the same one
  const bySlug = new Map<string, (typeof rows)[number]>()
  for (const r of rows) if (!bySlug.has(r.slug)) bySlug.set(r.slug, r)
  const chosen = [...bySlug.values()]
  const ids = chosen.map(r => r.id)
  const [rules, exceptions] = ids.length
    ? await Promise.all([
        db.select().from(scheduleRule).where(inArray(scheduleRule.productId, ids)),
        db.select().from(scheduleException).where(and(inArray(scheduleException.productId, ids), gte(scheduleException.onDate, date), lte(scheduleException.onDate, lastNight)))
      ])
    : [[], []]

  const stopOf = (p: (typeof chosen)[number]): QuoteStop => ({
    product: p.slug,
    label: p.name,
    priceBasis: p.priceBasis as PriceBasis,
    guestPricePesewas: p.guestPricePesewas,
    minGuests: p.minGuests,
    maxGuests: p.maxGuests,
    bookingMode: p.bookingMode,
    rules: rules.filter(r => r.productId === p.id).map(r => ({ daysOfWeek: r.daysOfWeek, startTimes: r.startTimes, capacityPerSlot: r.capacityPerSlot, validFrom: r.validFrom, validTo: r.validTo })),
    exceptions: exceptions.filter(x => x.productId === p.id).map(x => ({ onDate: x.onDate, closed: x.closed, capacity: x.capacity }))
  })
  // One quote per product: the engine works out units, the amount and availability on the first day
  const RANK = { open: 0, on_request: 1, full: 2, closed: 3 } as const
  const quoted = chosen.map((p) => {
    const line = quoteDay([stopOf(p)], { date, guests, nights, depositPercent: 100 }).lines[0]!
    if (p.kind !== 'stay_night') return { p, line }
    // A stay takes the worst night: closed or full on any night means not free for these dates
    let availability = line.availability
    for (const night of nightsOf.slice(1)) {
      const a = quoteDay([stopOf(p)], { date: night, guests, nights: 1, depositPercent: 100 }).lines[0]!.availability
      if (RANK[a] > RANK[availability]) availability = a
    }
    return { p, line: { ...line, availability } }
  })

  setHeader(event, 'cache-control', 'no-store')
  return {
    date,
    nights,
    guests,
    stays: quoted.filter(q => q.p.kind === 'stay_night').map(({ p, line }) => ({
      slug: p.slug,
      name: p.name,
      partnerName: p.partnerName,
      photo: p.photos?.[0] ?? null,
      guestPricePesewas: p.guestPricePesewas,
      priceBasis: p.priceBasis,
      amountPesewas: line.amountPesewas,
      unitLabel: line.unitLabel,
      note: line.note,
      availability: line.availability
    })),
    fits: quoted.filter(q => FITS.includes(q.p.kind) && (q.line.availability === 'open' || q.line.availability === 'on_request')).map(({ p, line }) => ({
      slug: p.slug,
      name: p.name,
      kind: p.kind,
      partnerName: p.partnerName,
      photo: p.photos?.[0] ?? null,
      startTimes: line.startTimes,
      availability: line.availability
    }))
  }
})
