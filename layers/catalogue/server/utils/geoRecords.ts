import type { H3Event } from 'h3'
import { and, asc, eq, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm'
import { organization, partnerProfile, product, scheduleException, scheduleRule, theme, trail } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { ownTerms } from '../../shared/utils/cancellation'
import { priceVaries, stayRatesOf } from '../../shared/utils/stayRates'
import { rideKey } from '../../shared/utils/vehicles'
import { publicVersion } from './publicCache'
import { starTotals } from '../../../booking/server/utils/ratings'
import { partnerRating, ratingBrief, type RatingBrief } from '../../../booking/shared/utils/ratings'
import { stayRateColumns } from './stayRateColumns'
import { bookingModeNow } from './instantPause'
import { stayRules } from '../../shared/utils/stayFit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { PICKUP_RULES, ROAD_RULES } from '../../shared/utils/plannerRules'
import { BOOKING_RULES } from '../../../booking/shared/utils/bookingRules'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { listedPlaces } from './staysNear'
import { productGates } from '../../../gates/server/utils/gates'

/**
 * Everything the sitemap, robots.txt and llms.txt may show (#27, #117):
 * themes that aren't hidden, published products, and partners with at least
 * one published product. The same rules as the public pages (docs/code/22),
 * so drafts and placeholder partners such as "Launch driver" never appear.
 * Cached for ten minutes; publishing shows up within that time.
 */
export const loadGeoRecords = defineCachedFunction(async (): Promise<GeoRecords> => {
  const db = getAdminDB()
  const themeRows = await db
    .select({ slug: theme.slug, name: theme.name, status: theme.status, content: theme.content, updatedAt: theme.updatedAt })
    .from(theme)
    .where(ne(theme.status, 'hidden'))
    .orderBy(asc(theme.sortOrder), asc(theme.name))

  const productRows = await db
    .select({
      id: product.id,
      partnerCancellation: product.partnerCancellation,
      slug: product.slug,
      name: product.name,
      kind: product.kind,
      description: product.description,
      priceBasis: product.priceBasis,
      guestPricePesewas: product.guestPricePesewas,
      included: product.included,
      excluded: product.excluded,
      photos: product.photos,
      meetingPoint: product.meetingPoint,
      lat: product.lat,
      lng: product.lng,
      durationMinutes: product.durationMinutes,
      minGuests: product.minGuests,
      maxGuests: product.maxGuests,
      minNights: product.minNights,
      stayFit: product.stayFit,
      ...stayRateColumns,
      noticeHours: product.noticeHours,
      bookingMode: bookingModeNow,
      airportPickup: product.airportPickup,
      bagsPerCar: product.bagsPerCar,
      childSeats: product.childSeats,
      pickupWaitMinutes: product.pickupWaitMinutes,
      airportDropoff: product.airportDropoff,
      dropoffLeadMinutes: product.dropoffLeadMinutes,
      hostId: product.organizationId,
      ride: product.ride,
      vehicle: product.vehicle,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
      partnerName: organization.name,
      partnerSlug: organization.slug,
      /** The host's own (#750): the supplier is the organisation that sells it */
      ownProduct: sql<boolean>`${product.supplierOrganizationId} = ${product.organizationId}`,
      partnerType: partnerProfile.partnerType,
      /** A host that is a partner too has a partner page, whatever it sells itself */
      supplierIsPartner: organization.isPartner,
      /** It has a published treasure trail (#128), so /trail/<slug> is a page */
      trail: sql<boolean>`${trail.live} is not null`
    })
    .from(product)
    .leftJoin(trail, eq(trail.productId, product.id))
    .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .leftJoin(partnerProfile, eq(partnerProfile.organizationId, product.supplierOrganizationId))
    .where(and(eq(product.status, 'published'), ne(product.inStay, 'only')))
    .orderBy(asc(product.name), asc(product.createdAt))

  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
  const themes: GeoTheme[] = themeRows.map((t) => {
    const c = (t.content ?? {}) as Record<string, unknown>
    const faqs = Array.isArray(c.faqs) ? (c.faqs as unknown[]).filter((f): f is { q: string, a: string } => !!f && typeof (f as { q?: unknown }).q === 'string' && typeof (f as { a?: unknown }).a === 'string') : []
    return { slug: t.slug, name: t.name, status: t.status as GeoTheme['status'], tagline: str(c.tagline), summary: str(c.summary), faqs, updatedAt: t.updatedAt.toISOString() }
  })

  // The public page /experiences/<slug> shows the oldest product with a slug, so list each slug once
  const experiences: GeoExperience[] = []
  const partners = new Map<string, GeoPartner>()
  const oldest = new Map<string, (typeof productRows)[number]>()
  for (const p of productRows) {
    const had = oldest.get(p.slug)
    if (!had || p.createdAt < had.createdAt) oldest.set(p.slug, p)
  }
  const listed = productRows.filter(p => oldest.get(p.slug) === p)
  // When each runs and its own terms, as its page shows them (D96), for llms-full.txt's questions (#391)
  const schedules = await productSchedules(listed.map(p => p.id))
  // Where guests meet (#1359, D484): everything here is on sale, and a gate pinned or taken off clears these records
  const gates = await productGates(listed.map(p => p.id))
  // System → Planner's when the product doesn't say (#661, D275); kept with these records, so a change shows when they are next made
  const pickupRules = await rulesNow(PICKUP_RULES)
  // What guests who went gave each (#774, D464): the same average and number its page shows
  const { rules: ratingRules, totals } = await starTotals(listed.map(p => p.id))
  const ratedBy = new Map<string | null, Array<RatingBrief | null>>()
  const rides = new Map<string, string>()
  for (const { id, partnerCancellation, airportPickup, bagsPerCar, childSeats, pickupWaitMinutes, weekendNights, weekendGuestPricePesewas, peakGuestPricePesewas, peakDates, peakMinNights, airportDropoff, dropoffLeadMinutes, supplierIsPartner, stayFit, hostId, ride, createdAt: _made, ...p } of listed) {
    const updatedAt = p.updatedAt.toISOString()
    // An airport pick-up (#540, D262): its big bags a car and children's seats, for the planner's arrival card
    const pickup = airportPickup && p.kind === 'transfer' && p.priceBasis === 'car' ? { bagsPerCar: bagsPerCar ?? pickupRules.bagsPerCar, childSeats, waitMinutes: pickupWaitMinutes ?? pickupRules.waitMinutes } : null
    // Weekend and peak nights (#209): the price is then the lowest, "from"
    const rates = stayRatesOf({ priceBasis: p.priceBasis, weekendNights, weekendGuestPricePesewas, peakGuestPricePesewas, peakDates, peakMinNights })
    // The drive back for the flight home (#644, D298)
    const dropoff = airportDropoff && p.kind === 'transfer' && p.priceBasis === 'car' ? { bagsPerCar: bagsPerCar ?? pickupRules.bagsPerCar, childSeats, leadMinutes: dropoffLeadMinutes ?? pickupRules.leadMinutes } : null
    // Vehicles for the same ride of one host share a mark (#1083, D419), which names neither
    const rideOf = ride ? `${hostId} ${!!pickup} ${!!dropoff} ${rideKey(ride)}` : null
    if (rideOf && !rides.has(rideOf)) rides.set(rideOf, `ride-${rides.size + 1}`)
    const rating = ratingBrief(totals.get(id), ratingRules)
    const gate = gates.get(id)
    experiences.push({ ...p, gate: gate?.open ? { path: gate.path, view: { pin: gate.view.pin, photo: gate.view.photo, look: gate.view.look } } : null, ride: rideOf ? rides.get(rideOf)! : null, ...stayRules(p.kind, stayFit), priceFrom: priceVaries({ weekendGuestPricePesewas, peakGuestPricePesewas, peakDates }), rates, pickup, dropoff, included: p.included ?? [], excluded: p.excluded ?? [], photos: p.photos ?? [], updatedAt, ownTerms: ownTerms(partnerCancellation), schedule: schedules.get(id) ?? { rules: [], closedDates: [] }, rating })
    ratedBy.set(p.partnerSlug, [...ratedBy.get(p.partnerSlug) ?? [], rating])
    const had = partners.get(p.partnerSlug)
    const noPage = p.ownProduct && !supplierIsPartner
    if (!had) partners.set(p.partnerSlug, { slug: p.partnerSlug, name: p.partnerName, partnerType: p.partnerType ?? 'other', updatedAt, noPage })
    else {
      if (updatedAt > had.updatedAt) had.updatedAt = updatedAt
      // Supplying another host's product makes it a partner with a page
      had.noPage &&= noPage
    }
  }
  return { themes, experiences, stayPlaces: listedPlaces(experiences, await rulesNow(ROAD_RULES)).map(({ slug, name }) => ({ slug, name })), partners: [...partners.values()].map(p => ({ ...p, rating: partnerRating(ratedBy.get(p.slug) ?? []) })).sort((a, b) => a.name.localeCompare(b.name)) }
}, { name: 'geo-records', maxAge: 600, swr: true, getKey: publicVersion })

/**
 * The schedule each product's page shows (`GET /api/experiences/:slug`, #179):
 * rules still in force, oldest first, and the closed days in the next 90. Two
 * queries for every product, not two each.
 */
async function productSchedules(ids: string[]): Promise<Map<string, NonNullable<GeoExperience['schedule']>>> {
  const out = new Map<string, NonNullable<GeoExperience['schedule']>>()
  if (!ids.length) return out
  const db = getAdminDB()
  const today = new Date().toISOString().slice(0, 10)
  const until = new Date(Date.now() + (await rulesNow(BOOKING_RULES)).listDays * 86_400_000).toISOString().slice(0, 10)
  const [rules, closed] = await Promise.all([
    db.select({ productId: scheduleRule.productId, daysOfWeek: scheduleRule.daysOfWeek, startTimes: scheduleRule.startTimes, validFrom: scheduleRule.validFrom, validTo: scheduleRule.validTo, minNights: scheduleRule.minNights })
      .from(scheduleRule).where(and(inArray(scheduleRule.productId, ids), or(isNull(scheduleRule.validTo), gte(scheduleRule.validTo, today))))
      .orderBy(asc(scheduleRule.validFrom), asc(scheduleRule.createdAt), asc(scheduleRule.id)),
    db.select({ productId: scheduleException.productId, onDate: scheduleException.onDate })
      .from(scheduleException).where(and(inArray(scheduleException.productId, ids), eq(scheduleException.closed, true), gte(scheduleException.onDate, today), lte(scheduleException.onDate, until)))
      .orderBy(asc(scheduleException.onDate))
  ])
  const of = (id: string) => out.get(id) ?? out.set(id, { rules: [], closedDates: [] }).get(id)!
  for (const r of rules) of(r.productId).rules.push({ daysOfWeek: r.daysOfWeek, startTimes: r.startTimes, from: r.validFrom, until: r.validTo, ...(r.minNights && r.minNights > 1 ? { minNights: r.minNights } : {}) })
  for (const x of closed) of(x.productId).closedDates!.push(x.onDate)
  return out
}

/** The site's public origin: NUXT_APP_URL when set, else the request's own */
export function geoSite(event: H3Event): GeoSite {
  const pub = useRuntimeConfig(event).public
  return {
    origin: trimOrigin((pub.baseURL as string | undefined) || getRequestURL(event).origin),
    ...geoBrand(siteBrand(pub)),
    bookingOpen: !!pub.bookingOpen,
    bookingOpensText: (pub.bookingOpensText as string | undefined) || 'February 2027',
    sellerName: (pub.sellerName as string | undefined) ?? ''
  }
}
