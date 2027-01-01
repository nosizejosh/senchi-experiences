import { and, asc, eq, gte, isNull, lte, or, ne } from 'drizzle-orm'
import { organization, partnerProfile, product, scheduleException, scheduleRule, trail } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { ownTerms } from '../../../shared/utils/cancellation'
import { priceVaries, stayRatesOf } from '../../../shared/utils/stayRates'
import { stayRateColumns } from '../../utils/stayRateColumns'
import { bookingModeNow } from '../../utils/instantPause'
import { productGates, pinOf } from '../../../../gates/server/utils/gates'
import { stayRules } from '../../../shared/utils/stayFit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ROAD_RULES } from '../../../shared/utils/plannerRules'
import { townOf } from '../../utils/townOf'
import { soldOutDays } from '../../../shared/utils/slots'
import type { PriceBasis } from '../../../shared/utils/quote'
import { productRating } from '../../../../booking/server/utils/ratings'
import { readDepartures } from '../../../../booking/server/utils/staySpace'
import { BOOKING_RULES } from '../../../../booking/shared/utils/bookingRules'

/**
 * GET /api/experiences/:slug — public (#26). One published product: what it
 * is, who runs it, what's included and its guest price (set by the pricing
 * engine; never the partner's net rate). A sys-admin can preview a draft
 * with ?preview=1. Net rates, partnership terms and estimate notes are
 * never returned (D8, D24). Also when it runs (#179): the schedule's days and
 * start times, and closed dates in the next `listDays` (System → Bookings); places per departure
 * only when the partner switched `showPlaces` on, and which departures are sold
 * out (#734), read as booking reads them; a stay's nights are its booking box's. And who runs it (#194):
 * the day the host tried it and the partner's checks in date (trustFacts, #136): the
 * guest gets each check's own sentence and expiry, never the record, note or document.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!PUBLIC_SLUG.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const preview = await canPreviewDrafts(event)

  const [row] = await getAdminDB()
    .select({
      slug: product.slug,
      kind: product.kind,
      name: product.name,
      description: product.description,
      priceBasis: product.priceBasis,
      guestPricePesewas: product.guestPricePesewas,
      tripPriced: product.tripPriced,
      included: product.included,
      excluded: product.excluded,
      photos: product.photos,
      scenes: product.scenes,
      trail: trail.live,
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
      showPlaces: product.showPlaces,
      id: product.id,
      status: product.status,
      partnerName: organization.name,
      partnerSlug: organization.slug,
      partnerType: partnerProfile.partnerType,
      testedOn: product.testedOn,
      needsLicence: product.needsLicence,
      requiredChecks: product.requiredChecks,
      hostId: product.organizationId,
      supplierId: product.supplierOrganizationId,
      partnerCancellation: product.partnerCancellation
    })
    .from(product)
    .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .leftJoin(partnerProfile, eq(partnerProfile.organizationId, product.supplierOrganizationId))
    .leftJoin(trail, eq(trail.productId, product.id))
    .where(preview ? eq(product.slug, slug) : and(eq(product.slug, slug), and(eq(product.status, 'published'), ne(product.inStay, 'only'))))
    .orderBy(asc(product.createdAt))
    .limit(1)

  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const { status, id, showPlaces, testedOn, needsLicence, requiredChecks, hostId, supplierId, partnerCancellation, stayFit, weekendNights, weekendGuestPricePesewas, peakGuestPricePesewas, peakDates, peakMinNights, trail: trailLive, tripPriced, ...rest } = row

  const gate = (await productGates([id])).get(id) ?? null
  // When it runs (#179): rules still in force, and closures and changes in the next `listDays` (90 by default, System → Bookings)
  const today = new Date().toISOString().slice(0, 10)
  const { listDays } = await rulesNow(BOOKING_RULES)
  const until = new Date(Date.now() + listDays * 86_400_000).toISOString().slice(0, 10)
  const db = getAdminDB()
  const rules = await db.select({ daysOfWeek: scheduleRule.daysOfWeek, startTimes: scheduleRule.startTimes, capacityPerSlot: scheduleRule.capacityPerSlot, validFrom: scheduleRule.validFrom, validTo: scheduleRule.validTo, minNights: scheduleRule.minNights })
    .from(scheduleRule).where(and(eq(scheduleRule.productId, id), or(isNull(scheduleRule.validTo), gte(scheduleRule.validTo, today))))
    .orderBy(asc(scheduleRule.validFrom), asc(scheduleRule.createdAt), asc(scheduleRule.id))
  const exceptions = await db.select({ onDate: scheduleException.onDate, closed: scheduleException.closed, capacity: scheduleException.capacity })
    .from(scheduleException).where(and(eq(scheduleException.productId, id), gte(scheduleException.onDate, today), lte(scheduleException.onDate, until)))
    .orderBy(asc(scheduleException.onDate))
  const departs = rest.priceBasis !== 'night' && rules.length > 0
  const free = departs ? (await readDepartures(db, [id], today, until)).get(id) ?? {} : {}

  return {
    ...rest,
    // The town it is in, for its one line of travel (#1270, D470)
    town: townOf(rest, await rulesNow(ROAD_RULES)),
    // Where guests meet (#1307, D484): the gate and its link, and where Directions goes
    gate: gate && { view: gate.view, path: gate.path },
    meetAt: gate?.view.pin ?? pinOf(rest),
    // The host's own product has no partner page to link (#750)
    ownProduct: hostId === supplierId,
    // Weekend and peak nights (#209): the price is then the lowest, "from", and the page lists each
    priceFrom: priceVaries({ tripPriced, weekendGuestPricePesewas, peakGuestPricePesewas, peakDates }),
    rates: stayRatesOf({ priceBasis: rest.priceBasis, weekendNights, weekendGuestPricePesewas, peakGuestPricePesewas, peakDates: peakDates.filter(p => p.to >= today), peakMinNights }),
    photos: rest.photos ?? [],
    // Who may stay (#866, D375): what the host said, never what the suggestions weigh
    ...stayRules(rest.kind, stayFit),
    // Look around before booking (#137), and its published treasure trail (#128): how many, never what they are
    scenes: rest.scenes ?? [],
    trail: trailLive ? { title: String(trailLive.title ?? ''), count: (trailLive.treasures as unknown[] | undefined)?.length ?? 0, boat: trailLive.mode === 'boat' } : null,
    // Who runs this (#194): only facts on file, worked out here
    trust: trustFacts({ testedOn, needsLicence, requiredChecks, checks: (await keptChecks(hostId, [supplierId])).get(supplierId) ?? [], kind: rest.kind, partnerType: rest.partnerType }, today),
    // Guests who went (#742, D334): null until enough have rated it; never a name, date or booking
    rating: await productRating(id),
    draft: status !== 'published',
    // Its own cancellation terms, as guest terms (D62, D75); null when the booking's terms apply
    ownTerms: ownTerms(partnerCancellation),
    schedule: {
      rules: rules.map(r => ({ daysOfWeek: r.daysOfWeek, startTimes: r.startTimes, from: r.validFrom, until: r.validTo, ...(r.minNights && r.minNights > 1 ? { minNights: r.minNights } : {}), ...(showPlaces ? { places: r.capacityPerSlot } : {}) })),
      closedDates: exceptions.filter(x => x.closed).map(x => x.onDate),
      soldOut: departs ? soldOutDays({ priceBasis: rest.priceBasis as PriceBasis, minGuests: rest.minGuests }, rules, exceptions, free, today, listDays + 1) : [],
      ...(showPlaces ? { changedDates: exceptions.filter(x => !x.closed && x.capacity != null).map(x => ({ date: x.onDate, places: x.capacity })) } : {})
    }
  }
})
