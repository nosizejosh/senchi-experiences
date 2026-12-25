import { and, asc, eq, gte, inArray, lte, ne } from 'drizzle-orm'
import { z } from 'zod'
import { organization, product, scheduleException, scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { addDaysIso, isIsoDate, quoteDay, type PriceBasis, type QuoteStop } from '../../shared/utils/quote'
import { priceVaries, stayRatesOf } from '../../shared/utils/stayRates'
import { stayRateColumns } from '../utils/stayRateColumns'
import { readDepartures, readStaySpace } from '../../../booking/server/utils/staySpace'
import { takenByNight } from '../../../booking/shared/utils/staySpace'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { aheadWords, BOOKING_RULES, earliestBookable, earliestWords, latestBookable } from '../../../booking/shared/utils/bookingRules'

/**
 * GET /api/stays?date=&nights=&guests= — public (#196, the Stays door).
 * Published stays for a first night, each priced for the nights and group by
 * the quote engine (D39), and the published experiences, meals and day passes
 * open on each day of the stay, from arrival to the day you leave (#201). A stay is only free when
 * every one of its nights is (the worst night wins), counting what is sold and
 * held on it and on the rooms that share its space (#274). Everything that sets an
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
  const ahead = await rulesNow(BOOKING_RULES)
  if (date < today) throw createError({ statusCode: 400, statusMessage: 'That date has passed.' })
  // The first day people can book from is a setting (#858, D350): the pages offer no earlier day, and the server refuses one
  if (date < earliestBookable(ahead)) throw createError({ statusCode: 400, statusMessage: `Bookings start from ${earliestWords(ahead)}.` })
  if (date > latestBookable(ahead)) throw createError({ statusCode: 400, statusMessage: `Plans open up to ${aheadWords(ahead.horizonDays)} ahead.` })

  // From the arrival day to the day you leave: stays are checked on every night, the rest on every day (#201)
  const leaving = new Date(Date.parse(`${date}T00:00:00Z`) + nights * DAY_MS).toISOString().slice(0, 10)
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
    minNights: product.minNights,
    ...stayRateColumns,
    bookingMode: product.bookingMode,
    photos: product.photos,
    stayFit: product.stayFit,
    partnerName: organization.name
  }).from(product)
    .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .where(and(and(eq(product.status, 'published'), ne(product.inStay, 'only')), inArray(product.kind, ['stay_night', ...FITS])))
    .orderBy(asc(product.createdAt), asc(product.slug))
  // The public pages show the oldest published product with a slug; use the same one
  const bySlug = new Map<string, (typeof rows)[number]>()
  for (const r of rows) if (!bySlug.has(r.slug)) bySlug.set(r.slug, r)
  const chosen = [...bySlug.values()]
  const ids = chosen.map(r => r.id)
  const [rules, exceptions] = ids.length
    ? await Promise.all([
        db.select().from(scheduleRule).where(inArray(scheduleRule.productId, ids)),
        db.select().from(scheduleException).where(and(inArray(scheduleException.productId, ids), gte(scheduleException.onDate, date), lte(scheduleException.onDate, leaving)))
      ])
    : [[], []]

  // Nights already sold, or taken by the rooms sharing a stay's space (#274, D314)
  const nightDates = Array.from({ length: nights }, (_, n) => addDaysIso(date, n))
  const space = await readStaySpace(db, chosen.filter(p => p.kind === 'stay_night').map(p => p.id), date, leaving)
  // Things to do on a departure with no room left aren't offered (#734)
  const free = await readDepartures(db, chosen.filter(p => p.kind !== 'stay_night').map(p => p.id), date, leaving)
  const stopOf = (p: (typeof chosen)[number]): QuoteStop => ({
    ...(p.kind === 'stay_night' ? { taken: takenByNight(space, p.id, nightDates) } : { free: free.get(p.id) }),
    product: p.slug,
    label: p.name,
    priceBasis: p.priceBasis as PriceBasis,
    guestPricePesewas: p.guestPricePesewas,
    minGuests: p.minGuests,
    maxGuests: p.maxGuests,
    minNights: p.minNights,
    rates: stayRatesOf(p),
    bookingMode: p.bookingMode,
    rules: rules.filter(r => r.productId === p.id).map(r => ({ daysOfWeek: r.daysOfWeek, startTimes: r.startTimes, capacityPerSlot: r.capacityPerSlot, validFrom: r.validFrom, validTo: r.validTo, minNights: r.minNights })),
    exceptions: exceptions.filter(x => x.productId === p.id).map(x => ({ onDate: x.onDate, closed: x.closed, capacity: x.capacity }))
  })
  // One quote per product: units, amount, and availability (a stay on every night, #201)
  const quoted = chosen.map(p => ({ p, line: quoteDay([stopOf(p)], { date, guests, nights, depositPercent: 100 }).lines[0]! }))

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
      // Every photo, for the card's swipe (#226)
      photos: p.photos ?? [],
      guestPricePesewas: p.guestPricePesewas,
      priceBasis: p.priceBasis,
      amountPesewas: line.amountPesewas,
      unitLabel: line.unitLabel,
      // The nights by rate when they aren't all the weekday rate (#209), and whether the price a night changes
      nightRates: line.nightRates ?? null,
      priceFrom: priceVaries(p),
      note: line.note,
      availability: line.availability,
      // Too small for the group on any date: all its rooms together sleep fewer than the group (#210)
      // Fewer nights than it takes from this arrival day (#215); and how many it suits, when fewer than it sleeps (#214)
      minNights: line.minNights,
      bestFor: p.stayFit?.comfortableFor && p.maxGuests && p.stayFit.comfortableFor < p.maxGuests ? p.stayFit.comfortableFor : null,
      tooSmall: !!p.maxGuests && rules.some(r => r.productId === p.id) && p.maxGuests * Math.max(...rules.filter(r => r.productId === p.id).map(r => r.capacityPerSlot)) < guests,
      sleepsUpTo: p.maxGuests && rules.some(r => r.productId === p.id) ? p.maxGuests * Math.max(...rules.filter(r => r.productId === p.id).map(r => r.capacityPerSlot)) : null
    })),
    // What's open on each day of the stay, 0 (arrival) to `nights` (the day you leave)
    fits: quoted.filter(q => FITS.includes(q.p.kind)).map(({ p }) => {
      const days = Array.from({ length: nights + 1 }, (_, d) => quoteDay([{ ...stopOf(p), day: d }], { date, guests, nights, depositPercent: 100 }).lines[0]!)
        .filter(l => l.availability === 'open' || l.availability === 'on_request')
      return { p, days }
    }).filter(f => f.days.length).map(({ p, days }) => ({
      slug: p.slug,
      name: p.name,
      kind: p.kind,
      partnerName: p.partnerName,
      photo: p.photos?.[0] ?? null,
      // Each day it's open, with its start times that day
      days: days.map(l => ({ day: l.day, date: l.date, startTimes: l.startTimes, availability: l.availability }))
    }))
  }
})
