import { and, asc, eq, gte, lte } from 'drizzle-orm'
import { z } from 'zod'
import { product, scheduleException, scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { addDaysIso, isIsoDate, quoteDay, type PriceBasis, type QuoteStop } from '../../../shared/utils/quote'

/**
 * GET /api/v1/availability — public (#118, D55): day by day for up to 14 days,
 * whether one published product is open for a group, its start times and the
 * group's price from the quote engine (D39). Everything that sets an amount is
 * read from the database; the query only says which product, when and how
 * many. Not a hold: places are held only at checkout.
 */
const query = z.object({
  product: z.string().regex(/^[a-z0-9-]{2,60}$/),
  date: z.string().refine(isIsoDate),
  days: z.coerce.number().int().min(1).max(14).default(1),
  guests: z.coerce.number().int().min(1).max(200).default(2),
  nights: z.coerce.number().int().min(1).max(14).optional()
})

const DAY_MS = 86_400_000

export default defineEventHandler(async (event) => {
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give product (a slug) and date (YYYY-MM-DD); days 1 to 14, guests 1 to 200 and nights 1 to 14 are optional.' })
  const q = parsed.data

  // Ghana is UTC all year: today in Accra is today in UTC
  const today = new Date().toISOString().slice(0, 10)
  const latest = new Date(Date.now() + 548 * DAY_MS).toISOString().slice(0, 10)
  if (q.date < today) throw createError({ statusCode: 400, statusMessage: 'That date has passed.' })
  if (q.date > latest) throw createError({ statusCode: 400, statusMessage: 'Availability opens up to 18 months ahead.' })

  const db = getAdminDB()
  // The public pages show the oldest published product with a slug; answer for the same one
  const [p] = await db.select({
    id: product.id,
    slug: product.slug,
    name: product.name,
    priceBasis: product.priceBasis,
    guestPricePesewas: product.guestPricePesewas,
    minGuests: product.minGuests,
    maxGuests: product.maxGuests,
    minNights: product.minNights,
    bookingMode: product.bookingMode
  }).from(product).where(and(eq(product.slug, q.product), eq(product.status, 'published'))).orderBy(asc(product.createdAt)).limit(1)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const isStay = p.priceBasis === 'night'
  const nights = isStay ? (q.nights ?? 1) : undefined
  const lastDate = addDaysIso(q.date, q.days - 1 + (nights ?? 0))
  const [rules, exceptions] = await Promise.all([
    db.select().from(scheduleRule).where(eq(scheduleRule.productId, p.id)),
    db.select().from(scheduleException).where(and(eq(scheduleException.productId, p.id), gte(scheduleException.onDate, q.date), lte(scheduleException.onDate, lastDate)))
  ])
  const stop: QuoteStop = {
    product: p.slug,
    label: p.name,
    priceBasis: p.priceBasis as PriceBasis,
    guestPricePesewas: p.guestPricePesewas,
    minGuests: p.minGuests,
    maxGuests: p.maxGuests,
    minNights: p.minNights,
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
  setHeader(event, 'cache-control', 'no-store')
  return { product: p.slug, guests: q.guests, ...(nights ? { nights } : {}), currency: 'GHS', days }
})
