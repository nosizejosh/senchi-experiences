import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { layoutRulesOf } from '../../../../catalogue/shared/utils/plannerRules'
import { booking, bookingLine, product, theme } from '~~/server/database/schema'
import { isSurprisePlan } from '../../utils/bookingView'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { layoutDay, type LayoutStop, type StopKind } from '../../../../catalogue/shared/utils/dayLayout'
import { TRIP_STATUSES, linesToLayout, tripStops } from '../../../shared/utils/tripCard'
import { retentionOf } from '../../utils/retentionPeriods'
import { stopPlaces } from '../../../../gates/server/utils/gates'
import { checkTripToken, tripCode } from '../../utils/tripLink'

/**
 * GET /api/trips/:token — public with the trip card's own token (#287, D66).
 * What the group needs and nothing private: the occasion, the date, the
 * day's stops at their times (each partner's departure where the booking
 * picked one, else the planner's layout), the meeting point of each stop,
 * and the cover. No names, contact details, amounts, payment state or
 * group size. A wrong code or token, a booking that isn't booked (or no
 * longer is), a trip past the link's days (60 by default) and a surprise (D180) all
 * answer 404.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`trip-card:${clientIp(event)}`, 120, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const token = String(getRouterParam(event, 'token') ?? '')
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Trip not found' })
  const code = tripCode(token)
  if (!code) throw notFound()
  const db = getAdminDB()
  const [b] = await db.select({ id: booking.id, status: booking.status, themeSlug: booking.themeSlug, onDate: booking.onDate, nights: booking.nights, groupPlanId: booking.groupPlanId, rules: booking.rules, createdAt: booking.createdAt }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkTripToken(token, b.id) || !TRIP_STATUSES.has(b.status)) throw notFound()
  // System → Guests and data's days, as they were when it was booked (#664)
  if (Date.parse(`${b.onDate}T23:59:59Z`) + (await retentionOf(b.createdAt)).linkDays * 86_400_000 < Date.now()) throw notFound()
  // A surprise's day is never shown on a link that can be forwarded (#134, D180): the guest of honour has their own
  if (b.groupPlanId && await isSurprisePlan(b.groupPlanId)) throw notFound()

  const lines = await db.select({ productId: bookingLine.productId, slug: bookingLine.productSlug, label: bookingLine.label, day: bookingLine.day, startTime: bookingLine.startTime, status: bookingLine.status, arrival: bookingLine.arrival })
    .from(bookingLine).where(and(eq(bookingLine.bookingId, b.id), isNull(bookingLine.stayOrderId))).orderBy(asc(bookingLine.sortOrder))
  const kept = lines.filter(l => l.status !== 'cancelled' && l.status !== 'declined')
  const ids = kept.map(l => l.productId).filter((x): x is string => !!x)
  const products = ids.length
    ? await db.select({ id: product.id, kind: product.kind, durationMinutes: product.durationMinutes, meetingPoint: product.meetingPoint, photos: product.photos, lat: product.lat, lng: product.lng, pickupWaitMinutes: product.pickupWaitMinutes, airportDropoff: product.airportDropoff, status: product.status }).from(product).where(inArray(product.id, ids))
    : []
  const byId = new Map(products.map(p => [p.id, p]))
  // Where to go now, on sale or not (#1307): they have booked it. Off sale, its photos and times are the partner's again
  const places = await stopPlaces(products)
  const [t] = await db.select({ name: theme.name, content: theme.content, tokens: theme.tokens }).from(theme).where(eq(theme.slug, b.themeSlug)).limit(1)

  // An airport pick-up's arrivals open the day as they did in the plan (#540); the flight itself never goes on the card
  const layout: LayoutStop[] = linesToLayout(kept.map((l) => {
    const p = byId.get(l.productId ?? '')
    return { slug: l.slug, label: l.label, day: l.day, startTime: l.startTime, kind: (p?.kind ?? null) as StopKind | null, durationMinutes: p?.durationMinutes ?? null, place: p?.lat != null && p?.lng != null ? { lat: p.lat, lng: p.lng } : null, waitMinutes: p?.pickupWaitMinutes ?? null, out: p?.airportDropoff ?? false, arrival: l.arrival ? { at: l.arrival.at, out: l.arrival.out, nextDay: l.arrival.nextDay, ride: l.arrival.ride } : null }
  }))
  const stops = tripStops(layoutDay(layout, { nights: b.nights ?? undefined, ...layoutRulesOf(b.rules) }), b.onDate, Object.fromEntries(kept.map(l => [l.slug, places.get(l.productId ?? '') ?? null])))
  const content = (t?.content ?? {}) as { tagline?: string, share?: { title?: string, invite?: string, cover?: string } }
  const firstPhoto = kept.map(l => byId.get(l.productId ?? '')).find(p => p?.status === 'published' && p.photos?.[0])?.photos?.[0] ?? null

  setHeader(event, 'cache-control', 'private, max-age=60')
  return {
    theme: b.themeSlug,
    occasion: t?.name ?? 'Your trip',
    tokens: t?.tokens ? safeTokens(t.tokens) : null,
    title: content.share?.title ?? null,
    invite: content.share?.invite ?? content.tagline ?? null,
    cover: content.share?.cover ? { src: content.share.cover, alt: t?.name ?? '' } : firstPhoto ? { src: firstPhoto.src, alt: firstPhoto.alt } : null,
    date: b.onDate,
    nights: b.nights,
    stops
  }
})
