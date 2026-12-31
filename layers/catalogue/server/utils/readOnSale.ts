import { and, asc, eq, gte, inArray, lte, ne } from 'drizzle-orm'
import { organization, product, scheduleException, scheduleRule } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { readDepartures, readStaySpace } from '../../../booking/server/utils/staySpace'
import { takenByNight } from '../../../booking/shared/utils/staySpace'
import { addDaysIso, type PriceBasis, type QuoteStop } from '../../shared/utils/quote'
import { stayRatesOf } from '../../shared/utils/stayRates'
import type { StayPlaces } from '../../shared/utils/stayOffers'
import { stayRateColumns } from './stayRateColumns'
import { bookingModeNow } from './instantPause'

/**
 * The published products of these kinds as the quote engine reads them, with
 * their schedule, closed days and what is sold and held from `from` to
 * `leaving` (#827). The Stays door's list (`GET /api/stays`) and its calendar
 * (`GET /api/stays/nights`) both read here, so a night free on one is free on
 * the other. With `slug`, that product alone. No rates, markups or contacts.
 */
export async function readOnSale(db: ReturnType<typeof getAdminDB>, o: { kinds: string[], from: string, leaving: string, slug?: string }) {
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
    bookingMode: bookingModeNow,
    photos: product.photos,
    stayFit: product.stayFit,
    lat: product.lat,
    lng: product.lng,
    supplierId: product.supplierOrganizationId,
    partnerName: organization.name
  }).from(product)
    .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .where(and(and(eq(product.status, 'published'), ne(product.inStay, 'only')), inArray(product.kind, o.kinds), o.slug ? eq(product.slug, o.slug) : undefined))
    .orderBy(asc(product.createdAt), asc(product.slug))
  // The public pages show the oldest published product with a slug; use the same one
  const bySlug = new Map<string, (typeof rows)[number]>()
  for (const r of rows) if (!bySlug.has(r.slug)) bySlug.set(r.slug, r)
  const chosen = [...bySlug.values()]
  const ids = chosen.map(r => r.id)
  const [rules, exceptions] = ids.length
    ? await Promise.all([
        db.select().from(scheduleRule).where(inArray(scheduleRule.productId, ids)),
        db.select().from(scheduleException).where(and(inArray(scheduleException.productId, ids), gte(scheduleException.onDate, o.from), lte(scheduleException.onDate, o.leaving)))
      ])
    : [[], []]

  // Nights already sold, or taken by the rooms sharing a stay's space (#274, D314)
  const nightDates: string[] = []
  for (let d = o.from; d < o.leaving; d = addDaysIso(d, 1)) nightDates.push(d)
  const space = await readStaySpace(db, chosen.filter(p => p.kind === 'stay_night').map(p => p.id), o.from, o.leaving)
  // Things to do on a departure with no room left aren't offered (#734)
  const free = await readDepartures(db, chosen.filter(p => p.kind !== 'stay_night').map(p => p.id), o.from, o.leaving)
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
  // Which rooms may be put together for a group (#867), as the suggestions read it: one supplier's, by their key (D263), never a whole with its own part (#274)
  const slugById = new Map(chosen.map(p => [p.id, p.slug]))
  const places: StayPlaces = new Map(chosen.filter(p => p.kind === 'stay_night').map(p => [p.slug, {
    together: p.stayFit?.together ? `${p.supplierId}:${p.stayFit.together}` : null,
    partOf: slugById.get(space.kin.get(p.id)?.whole ?? '') ?? null
  }]))
  return { chosen, rules, stopOf, places }
}
