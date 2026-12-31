import { rulesNow } from '~~/server/utils/ruleSettings'
import { ROAD_RULES } from '../../../shared/utils/plannerRules'
import { pinOf } from '../../../../gates/server/utils/gates'
import { townOf } from '../../utils/townOf'

/**
 * GET /api/experiences — public (#112). Published experiences for the home
 * page and the planner's swap and add sheets (#111): name, kind, partner,
 * guest price, duration, group limits, how it books, what's included (#191) and where to meet (#96). The same published-only
 * records as the sitemap (loadGeoRecords): no drafts, no placeholder
 * partners, no net rates, nothing about guests (D27, docs/code/22).
 */
export default defineEventHandler(async () => {
  const [{ experiences }, road] = await Promise.all([loadGeoRecords(), rulesNow(ROAD_RULES)])
  return experiences.map(e => ({
    slug: e.slug,
    name: e.name,
    kind: e.kind ?? null,
    partnerName: e.partnerName,
    guestPricePesewas: e.guestPricePesewas,
    // A stay whose weekend or peak nights cost more: "from" (#209)
    ...(e.priceFrom ? { priceFrom: true } : {}),
    priceBasis: e.priceBasis,
    durationMinutes: e.durationMinutes,
    minGuests: e.minGuests,
    maxGuests: e.maxGuests,
    bookingMode: e.bookingMode,
    included: e.included,
    excluded: e.excluded,
    // Where to meet, for directions and the calendar (#96)
    meetingPoint: e.meetingPoint ?? null,
    // Where it happens, for travel times from where the guest starts (#131, D182); null until the host sets it
    place: e.lat != null && e.lng != null ? { lat: e.lat, lng: e.lng } : null,
    // Where Directions goes (#1307): its gate, or its pin when that is more than a town's own point
    meetAt: pinOf(e),
    // The town that is in, for "in Akosombo" (#1270, D470)
    town: townOf(e, road),
    // An airport pick-up's big bags a car, children's seats and wait after landing, for the planner (#540, D262)
    pickup: e.pickup ?? null,
    // It has a published treasure trail, at /trail/<slug> (#128)
    trail: e.trail === true,
    dropoff: e.dropoff ?? null,
    // One vehicle of a ride, so the planner lists the ride once (#1083, D419): a mark its vehicles share
    ...(e.ride ? { ride: e.ride, vehicle: e.vehicle } : {}),
    // The cover only: the list feeds cards and the planner (#193)
    photo: e.photos[0] ?? null,
    // What guests who went gave it, only once enough have (#774, D464)
    ...(e.rating ? { rating: e.rating } : {}),
    // Every photo, for the planner's stop sheet (#228)
    photos: e.photos
  }))
})
