import { and, asc, eq, gte, inArray, lte, ne } from 'drizzle-orm'
import { z } from 'zod'
import { policyPreset, product, scheduleException, scheduleRule, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isIsoDate, quoteDay, type PriceBasis, type QuoteStop } from '../../../shared/utils/quote'

/**
 * POST /api/plan/quote — public (#111, D39). Prices an occasion's day for a
 * group on a date: { theme, date, guests, nights?, stops? }. `stops` is the
 * guest's own day (shape it, D40): product slugs in order, each one either
 * on the occasion's day or a published product; anything else is refused.
 * On a trip with nights, a stop may be { product, day }: day 0 is the
 * arrival day, `nights` the day you leave, and each stop is checked on its
 * own day's date (#201). A stop may also say how many of the group it is
 * for, { product, guests }, so two units put together are priced for their
 * own share (#207). Everything that sets an
 * amount (prices, seats, schedules, the deposit) is read from the database;
 * the request only says which occasion, when and how many. Published
 * products only: a draft or placeholder stop is "to confirm" with no price,
 * and the response never carries net rates, markups or partner contacts.
 * Nothing is held or booked here.
 */
const body = z.object({
  theme: z.string().regex(/^[a-z0-9-]{2,60}$/),
  date: z.string().refine(isIsoDate, 'date must be YYYY-MM-DD'),
  guests: z.number().int().min(1).max(200),
  nights: z.number().int().min(1).max(30).optional(),
  // A slug, or { product, day?, guests? }: a stop on another day of a trip (#201), or for part of the group (#207)
  stops: z.array(z.union([
    z.string().regex(/^[a-z0-9-]{2,80}$/),
    z.object({ product: z.string().regex(/^[a-z0-9-]{2,80}$/), day: z.number().int().min(0).max(30).optional(), guests: z.number().int().min(1).max(200).optional() })
  ])).min(1).max(12)
    .refine(a => new Set(a.map(x => typeof x === 'string' ? x : x.product)).size === a.length, 'each stop once').optional()
})

const DAY_MS = 86_400_000

export default defineEventHandler(async (event) => {
  if (!allowRequest(`quote:${clientIp(event)}`, 60, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give an occasion, a date (YYYY-MM-DD), the number of guests (1 to 200) and at most 12 different stops.' })
  const input = parsed.data

  // Ghana is UTC all year: today in Accra is today in UTC
  const today = new Date().toISOString().slice(0, 10)
  const latest = new Date(Date.now() + 548 * DAY_MS).toISOString().slice(0, 10)
  if (input.date < today) throw createError({ statusCode: 400, statusMessage: 'That date has passed.' })
  if (input.date > latest) throw createError({ statusCode: 400, statusMessage: 'Plans open up to 18 months ahead.' })

  const db = getAdminDB()
  const [t] = await db.select().from(theme).where(and(eq(theme.slug, input.theme), ne(theme.status, 'hidden'))).limit(1)
  if (!t) throw createError({ statusCode: 404, statusMessage: 'Theme not found' })
  if (t.status !== 'bookable') throw createError({ statusCode: 409, statusMessage: 'This occasion is coming soon and cannot be planned yet.' })

  const [policy] = t.policyPresetSlug
    ? await db.select({ slug: policyPreset.slug, name: policyPreset.name, depositPercent: policyPreset.depositPercent, balanceDaysBefore: policyPreset.balanceDaysBefore }).from(policyPreset).where(eq(policyPreset.slug, t.policyPresetSlug)).limit(1)
    : []

  const bundle = t.defaultBundle ?? []
  const fromBundle = new Map(bundle.map(i => [i.product, i]))
  const asked = (input.stops ?? bundle.map(i => i.product)).map(x => typeof x === 'string' ? { product: x, day: 0, guests: undefined } : { product: x.product, day: x.day ?? 0, guests: x.guests })
  const wanted = asked.map(x => x.product)
  const dayOf = new Map(asked.map(x => [x.product, x.day]))
  // A share bigger than the group is the whole group (the engine clamps it too)
  const shareOf = new Map(asked.filter(x => x.guests).map(x => [x.product, Math.min(x.guests!, input.guests)]))  // Days run from the arrival day (0) to the day you leave; without nights, everything is on day 0
  const lastDay = input.nights ?? 0
  const lastDate = new Date(Date.parse(`${input.date}T00:00:00Z`) + lastDay * DAY_MS).toISOString().slice(0, 10)
  const slugs = [...new Set([...bundle.map(i => i.product), ...wanted])]
  const rows = slugs.length
    ? await db.select({
        id: product.id,
        slug: product.slug,
        name: product.name,
        priceBasis: product.priceBasis,
        guestPricePesewas: product.guestPricePesewas,
        minGuests: product.minGuests,
        maxGuests: product.maxGuests,
        minNights: product.minNights,
        bookingMode: product.bookingMode
      }).from(product).where(and(inArray(product.slug, slugs), eq(product.status, 'published'))).orderBy(asc(product.createdAt))
    : []
  // The public pages show the oldest published product with a slug; quote the same one
  const bySlug = new Map<string, (typeof rows)[number]>()
  for (const r of rows) if (!bySlug.has(r.slug)) bySlug.set(r.slug, r)
  const ids = [...bySlug.values()].map(r => r.id)
  const [rules, exceptions] = ids.length
    ? await Promise.all([
        db.select().from(scheduleRule).where(inArray(scheduleRule.productId, ids)),
        db.select().from(scheduleException).where(and(inArray(scheduleException.productId, ids), gte(scheduleException.onDate, input.date), lte(scheduleException.onDate, lastDate)))
      ])
    : [[], []]

  // A stop the guest added must be published; the occasion's own stops may still be drafts ("to confirm")
  const unknown = wanted.filter(slug => !fromBundle.has(slug) && !bySlug.has(slug))
  // Named, so the planner can take out a stop that was unpublished after the guest added it (#168)
  if (unknown.length) throw createError({ statusCode: 400, statusMessage: 'One of those stops is not open for planning.', data: { unavailable: unknown } })

  const stops: QuoteStop[] = wanted.map((slug) => {
    const item = fromBundle.get(slug)
    const p = bySlug.get(slug)
    if (!p) {
      return { product: slug, label: item!.label, priceBasis: null, guestPricePesewas: null, minGuests: 1, maxGuests: null, bookingMode: 'on_request', rules: [], exceptions: [], day: Math.min(dayOf.get(slug) ?? 0, lastDay), guests: shareOf.get(slug) }
    }
    return {
      product: slug,
      label: item?.label ?? p.name,
      priceBasis: p.priceBasis as PriceBasis,
      guestPricePesewas: p.guestPricePesewas,
      minGuests: p.minGuests,
      maxGuests: p.maxGuests,
      minNights: p.minNights,
      bookingMode: item?.booking ?? p.bookingMode,
      rules: rules.filter(r => r.productId === p.id).map(r => ({ daysOfWeek: r.daysOfWeek, startTimes: r.startTimes, capacityPerSlot: r.capacityPerSlot, validFrom: r.validFrom, validTo: r.validTo, minNights: r.minNights })),
      exceptions: exceptions.filter(x => x.productId === p.id).map(x => ({ onDate: x.onDate, closed: x.closed, capacity: x.capacity })),
      day: Math.min(dayOf.get(slug) ?? 0, lastDay),
      guests: shareOf.get(slug)
    }
  })

  // Stays shared out between units must give every guest a bed: the shares add up to the group (#207)
  const stays = stops.filter(s => s.priceBasis === 'night')
  if (stays.some(s => s.guests) && (stays.some(s => !s.guests) || stays.reduce((n, s) => n + s.guests!, 0) !== input.guests)) {
    throw createError({ statusCode: 400, statusMessage: 'When the group is shared between stays, the shares must add up to everyone.' })
  }

  const quote = quoteDay(stops, { date: input.date, guests: input.guests, nights: input.nights, depositPercent: policy?.depositPercent ?? 100, balanceDaysBefore: policy?.balanceDaysBefore ?? null, today })
  setHeader(event, 'cache-control', 'no-store')
  // The terms the money follows (#32): deposit and when the balance is due
  return { theme: t.slug, currency: 'GHS', policy: policy ? { slug: policy.slug, name: policy.name, depositPercent: policy.depositPercent, balanceDaysBefore: policy.balanceDaysBefore } : null, ...quote }
})
