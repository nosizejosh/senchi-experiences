import { and, asc, eq, gte, inArray, isNull, lte, ne, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { affiliate, partnership, policyPreset, product, promoCode, scheduleException, scheduleRule, theme } from '~~/server/database/schema'
import { getCodeSettings } from '../../../booking/server/utils/codeSettings'
import { foundingOff, foundingUntil } from '../../../booking/shared/utils/codes'
import { getTaxSettings } from './taxSettings'
import { stayRateColumns } from './stayRateColumns'
import { bookingModeNow, instantPaused } from './instantPause'
import { modeNow } from '../../shared/utils/instantPause'
import { taxBreakdown, taxesFor } from '../../shared/utils/tax'
import { floorPrice } from '../../../booking/shared/utils/corporate'
import { feeRate, PAYSTACK_RULES } from '../../../booking/shared/utils/termsFeesRules'
import type { BookedTrip } from '../../shared/utils/ridePrice'
import { priceRides, type KeptRide, type PricedRide } from './ridePriceQuote'
import type { CancellationTier, RefundTier } from '~~/server/database/schema'
import { readDepartures, readStaySpace, type SpaceIgnore } from '../../../booking/server/utils/staySpace'
import { takeNights, takenByNight } from '../../../booking/shared/utils/staySpace'
import { nightsNet, partnerUnitPesewas } from '../../../booking/shared/utils/payouts'
import { getAdminDB } from '~~/server/utils/db-admin'
import { addDaysIso, isIsoDate, quoteDay, type PriceBasis, type Quote, type QuoteLine, type QuoteStop } from '../../shared/utils/quote'
import { ownTerms } from '../../shared/utils/cancellation'
import { normaliseCode, promoAtTotal, promoMessage, promoOutcome, type PromoOutcome } from '../../shared/utils/promo'
import { startingStatus } from '../../../booking/shared/utils/holds'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { stayRatesOf } from '../../shared/utils/stayRates'
import { vehicleOf } from '../../shared/utils/vehicles'
import { aheadWords, BOOKING_RULES, earliestBookable, latestBookable, tooSoonWords } from '../../../booking/shared/utils/bookingRules'
import { HOST_BOOKING_RULES } from '../../../booking/shared/utils/hostBookingRules'
import { childSeatsProblem, departureProblem, isClock, normaliseFlight, type Arrival, type Ride } from '../../shared/utils/pickup'
import { DAY_RULES, PICKUP_RULES, ROAD_RULES } from '../../shared/utils/plannerRules'
import { carHome, type LayoutStop, type StopKind } from '../../shared/utils/dayLayout'
import { COMPANY_TOKEN } from '../../../booking/shared/utils/companyLink'
import { linkPrices, resolveLink, type AgreedTrip, type LinkedCompany } from '../../../booking/server/utils/companyLinks'

/** Why a good code doesn't come off a day the host prices (#408) */
export const HOST_PRICES_CODE = 'Your host prices this day for your group, so a code can\'t come off it.'

/**
 * Prices an occasion's day from the database (D39, D41). Shared by the
 * public quote (`POST /api/plan/quote`) and booking submit (#35), so a
 * booking is always priced the way the guest's quote was, and never from
 * anything the request says about money. Throws the same 400/404/409
 * errors the quote route always gave.
 */
/** One arrival on an airport pick-up (#540, D262) or departure on a drop-off (#644, D298); the flight and time may be blank while planning, and are needed to book */
const arrivalBody = z.object({
  flight: z.string().max(12).optional(),
  at: z.string().max(5).optional(),
  day: z.number().int().min(0).max(31).optional(),
  people: z.number().int().min(1).max(200),
  childSeats: z.number().int().min(0).max(200).default(0),
  // System → Planner's limit is checked in planDay; this is its highest bound
  bags: z.number().int().min(0).max(100).default(0),
  // May share cars with flights landing close by (#737, D333); a flight home never does
  share: z.literal(true).optional()
})

const PLACE_ID = /^(?:builtin|osm|mapbox|google):[\w-]{1,622}$/

export const planRequest = z.object({
  theme: z.string().regex(/^[a-z0-9-]{2,60}$/),
  date: z.string().refine(isIsoDate, 'date must be YYYY-MM-DD'),
  guests: z.number().int().min(1).max(200),
  nights: z.number().int().min(1).max(30).optional(),
  // A slug, or { product, day?, guests? }: a stop on another day of a trip (#201), or for part of the group (#207)
  stops: z.array(z.union([
    z.string().regex(/^[a-z0-9-]{2,80}$/),
    z.object({ product: z.string().regex(/^[a-z0-9-]{2,80}$/), day: z.number().int().min(0).max(30).optional(), guests: z.number().int().min(1).max(200).optional(),
      // An airport pick-up's arrivals (#540, D262): one line and its own car or cars each
      arrivals: z.array(arrivalBody).min(1).max(20).optional(),
      // A ride priced by the trip (#1121, D531): which places, by the id the place service gave, and how long the car waits to bring them back. Never a distance or an amount
      trip: z.strictObject({ from: z.string().regex(PLACE_ID), to: z.string().regex(PLACE_ID), waitHours: z.number().int().min(1).max(16).optional() }).optional() })
  ])).min(1).max(12)
    .refine(a => new Set(a.map(x => typeof x === 'string' ? x : x.product)).size === a.length, 'each stop once').optional(),
  /** An offer code as the guest typed it (#275, D100); one that doesn't apply prices the day without it */
  code: z.string().max(40).optional(),
  /** The partner or affiliate link that brought the guest (`?ref=`, D112) and how many days ago they first clicked it (#62, D171) */
  ref: z.object({ slug: z.string().regex(/^[a-z0-9._-]{1,60}$/), days: z.number().int().min(0).max(400) }).optional(),
  /** A company's booking link (#585, D256): its card's prices, and the booking named for it */
  company: z.string().regex(COMPANY_TOKEN).optional()
})
export type PlanRequest = z.infer<typeof planRequest>

export const PLAN_REQUEST_HELP = 'Give an occasion, a date (YYYY-MM-DD), the number of guests (1 to 200) and at most 12 different stops.'

const DAY_MS = 86_400_000

/** A published product the quote priced, as booking submit needs it */
export interface PlannedProduct {
  id: string
  organizationId: string
  supplierOrganizationId: string
  slug: string
  name: string
  kind: string
  /** Where it happens, for the drive a booking keeps (#1270, D470) */
  lat: number | null
  lng: number | null
  priceBasis: PriceBasis
  guestPricePesewas: number | null
  maxGuests: number | null
  bookingMode: string
  hasSchedule: boolean
  /** Places a day sellable without asking the partner; 0 = no daily limit (D8, D80) */
  dailyInstantAllotment: number
  /** The product's own cancellation terms as guest terms (D62, D75); null for the booking's */
  ownTerms: RefundTier[] | null
  /** What the partner is paid per unit, copied onto the line at submit (#46, D124); null for the host's own products */
  unitNetPesewas: number | null
  /** What the partner is paid for all its nights here, when their rates differ (#209); null: units × unitNetPesewas */
  netPesewas: number | null
  /** What the partner keeps when a guest cancels (the product's Schedule A row, else the agreement's scale), copied at submit */
  partnerTerms: CancellationTier[] | null
  /** Picks up from the airport (#540, D262): booked on the guest site only with its arrivals */
  airportPickup: boolean
  /** Drops off at the airport (#644, D298): booked on the guest site only with its departures */
  airportDropoff: boolean
  /** The ride it is one vehicle for (#1083, D419) */
  /** Priced by the trip (#1121, D531) */
  tripPriced: boolean
  ride: string | null
}

export interface PolicySnapshot {
  slug: string
  name: string
  depositPercent: number
  balanceDaysBefore: number | null
  refundTiers: RefundTier[]
  usesPartnerTerms: boolean
  wording: Record<string, string>
}

export interface PlannedDay {
  theme: { id: string, slug: string, bookingMode: string | null, /** How a group's split is paid (#548, D192) */ splitPays: 'full' | 'deposit' }
  policy: PolicySnapshot | null
  quote: Quote
  /** The engine's input stops, in the guest's order */
  stops: QuoteStop[]
  /** Published products by slug (the oldest with a slug, as the public pages show) */
  products: Map<string, PlannedProduct>
  today: string
  /** The offer code's outcome (#275, D100); null when none was given */
  promo: (PromoOutcome & { applied: boolean, message: string | null }) | null
  /** An airport pick-up's arrivals, or a drop-off's departures (#644), by product, flights normalised (#540, D262): what submit copies onto each line */
  arrivals: Map<string, Arrival[]>
  /** Rides priced by the trip (#1121, D531), by product: what submit copies onto each line */
  trips: Map<string, BookedTrip>
  /** The company whose link priced this (#585, D256), or null; `carded`: a stop is on its card that day */
  company: (LinkedCompany & { carded: boolean }) | null
  /** The host prices it instead (a big group, or an occasion by quote): the same rule submit holds places by */
  hostPrices: boolean
  /** The largest group this day's host takes without pricing it first (#674, D295): its own, else the platform's */
  quoteAboveGuests: number
}

/** `ignore`: a booking or shared plan being priced again, whose own nights don't count against it (#274) */
/**
 * Whose day it is, for the rules a host sets for its own bookings (#674): the
 * one host selling every published stop, or, when none is published yet, the
 * one listing them, as submit finds it. Null when stops belong to several
 * hosts (submit refuses those) or to none: the platform's rules apply.
 */
async function hostOfDay(wanted: string[], bySlug: Map<string, { organizationId: string }>): Promise<string | null> {
  const hosts = new Set(wanted.flatMap(slug => bySlug.get(slug)?.organizationId ?? []))
  if (!hosts.size && wanted.length) {
    for (const r of await getAdminDB().selectDistinct({ org: product.organizationId }).from(product).where(inArray(product.slug, wanted))) hosts.add(r.org)
  }
  return hosts.size === 1 ? [...hosts][0]! : null
}

/** The largest group an occasion's host takes without pricing it first (#674), for its page's words: the host of its own stops, else the platform's */
export async function groupSizeOf(slugs: string[]): Promise<number> {
  const rows = slugs.length ? await getAdminDB().select({ slug: product.slug, organizationId: product.organizationId }).from(product).where(and(inArray(product.slug, slugs), eq(product.status, 'published'))).orderBy(asc(product.createdAt)) : []
  const bySlug = new Map<string, { organizationId: string }>()
  for (const r of rows) if (!bySlug.has(r.slug)) bySlug.set(r.slug, r)
  return (await rulesNow(HOST_BOOKING_RULES, await hostOfDay(slugs, bySlug))).quoteAboveGuests
}

/** `rides`: and the flights that share its cars, which may each carry their `ride` (#737), and `bagsPerCar` where the product doesn't say. `bookedCars`: a booking being moved keeps the cars it was booked with (D267): by product, each departure's day and time. `exists`: the day belongs to a booking already made, so the first day people can book from doesn't stop it (#916); a booking or a group's plan named in `ignore` says the same. `agreed`: the company a booking is for, priced from the card in force on its trip's first day (#1013, D414); from the booking on the server only, never a request */
export async function planDay(input: PlanRequest, ignore: SpaceIgnore = {}, opts: { bookedCars?: Map<string, Array<{ day: number, at: string }>>, rides?: Map<string, Array<Ride | null>>, bagsPerCar?: number, exists?: boolean, agreed?: AgreedTrip | null, /** The rides a booking was made with, by product (#1121): a move keeps their trip and price */ trips?: Map<string, KeptRide>, /** Whose page asks, for a map company's daily limit (R39): only ever a count, never kept */ address?: string } = {}): Promise<PlannedDay> {
  // Ghana is UTC all year: today in Accra is today in UTC
  const today = new Date().toISOString().slice(0, 10)
  // System → Bookings (#657): how far ahead
  const bookingNow = await rulesNow(BOOKING_RULES)
  if (input.date < today) throw createError({ statusCode: 400, statusMessage: 'That date has passed.' })
  if (!opts.exists && !ignore.bookingId && !ignore.groupPlanId && input.date < earliestBookable(bookingNow)) throw createError({ statusCode: 400, statusMessage: tooSoonWords(bookingNow) }) // #858, D350; #863, D374
  if (input.date > latestBookable(bookingNow)) throw createError({ statusCode: 400, statusMessage: `Plans open up to ${aheadWords(bookingNow.horizonDays)} ahead.` })

  // A company's link (#585, D256): one that has ended is refused, so the phone forgets it rather than show the wrong prices
  const linked = input.company ? await resolveLink(input.company) : null
  const company = linked
  if (input.company && !company) throw createError({ statusCode: 410, statusMessage: 'This company booking link has ended. Ask your company for its new link.', data: { companyLink: 'ended' } })

  const db = getAdminDB()
  const [t] = await db.select().from(theme).where(and(eq(theme.slug, input.theme), ne(theme.status, 'hidden'))).limit(1)
  if (!t) throw createError({ statusCode: 404, statusMessage: 'Theme not found' })
  if (t.status !== 'bookable') throw createError({ statusCode: 409, statusMessage: 'This occasion is coming soon and cannot be planned yet.' })

  const [policy] = t.policyPresetSlug
    ? await db.select({
        slug: policyPreset.slug,
        name: policyPreset.name,
        depositPercent: policyPreset.depositPercent,
        balanceDaysBefore: policyPreset.balanceDaysBefore,
        refundTiers: policyPreset.refundTiers,
        usesPartnerTerms: policyPreset.usesPartnerTerms,
        wording: policyPreset.wording
      }).from(policyPreset).where(eq(policyPreset.slug, t.policyPresetSlug)).limit(1)
    : []

  const bundle = t.defaultBundle ?? []
  const fromBundle = new Map(bundle.map(i => [i.product, i]))
  const asked = (input.stops ?? bundle.map(i => i.product)).map(x => typeof x === 'string' ? { product: x, day: 0, guests: undefined, arrivals: undefined, trip: undefined } : { product: x.product, day: x.day ?? 0, guests: x.guests, arrivals: x.arrivals, trip: x!.trip })
  const wanted = asked.map(x => x.product)
  const dayOf = new Map(asked.map(x => [x.product, x.day]))
  // A share bigger than the group is the whole group (the engine clamps it too)
  const shareOf = new Map(asked.filter(x => x.guests).map(x => [x.product, Math.min(x.guests!, input.guests)]))
  // Days run from the arrival day (0) to the day you leave; without nights, everything is on day 0
  const lastDay = input.nights ?? 0
  const lastDate = new Date(Date.parse(`${input.date}T00:00:00Z`) + lastDay * DAY_MS).toISOString().slice(0, 10)
  const slugs = [...new Set([...bundle.map(i => i.product), ...wanted])]
  const rows = slugs.length
    ? await db.select({
        id: product.id,
        organizationId: product.organizationId,
        supplierOrganizationId: product.supplierOrganizationId,
        slug: product.slug,
        name: product.name,
        kind: product.kind,
        priceBasis: product.priceBasis,
        guestPricePesewas: product.guestPricePesewas,
        minGuests: product.minGuests,
        maxGuests: product.maxGuests,
        minNights: product.minNights,
        airportPickup: product.airportPickup,
        airportDropoff: product.airportDropoff,
        dropoffLeadMinutes: product.dropoffLeadMinutes,
        lat: product.lat,
        lng: product.lng,
        bagsPerCar: product.bagsPerCar,
        childSeats: product.childSeats,
        vehicle: product.vehicle,
        ride: product.ride,
        tripPriced: product.tripPriced,
        markupPercent: product.markupPercent,
        bookingMode: bookingModeNow,
        // An occasion names its own way of booking a stop: a paused partner's is on request there too (#1089, D450)
        instantPaused,
        dailyInstantAllotment: product.dailyInstantAllotment,
        partnerCancellation: product.partnerCancellation,
        netRatePesewas: product.netRatePesewas,
        ...stayRateColumns,
        weekendRatePesewas: product.weekendRatePesewas,
        peakRatePesewas: product.peakRatePesewas,
        commissionPercent: product.commissionPercent,
        rateBasis: partnership.rateBasis,
        agreementCommission: partnership.commissionPercent,
        agreementScale: partnership.cancellationScale
      }).from(product).leftJoin(partnership, eq(partnership.id, product.partnershipId))
        .where(and(inArray(product.slug, slugs), and(eq(product.status, 'published'), ne(product.inStay, 'only')))).orderBy(asc(product.createdAt))
    : []
  // The public pages show the oldest published product with a slug; quote the same one
  const bySlug = new Map<string, (typeof rows)[number]>()
  for (const r of rows) if (!bySlug.has(r.slug)) bySlug.set(r.slug, r)
  // The drive to the airport is the last day's unless said (#644), as for a group's plan or an assistant
  for (const x of input.stops ?? []) {
    const slug = typeof x === 'string' ? x : x.product
    if (bySlug.get(slug)?.airportDropoff && (typeof x === 'string' || x.day == null)) dayOf.set(slug, lastDay)
  }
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

  // The company's card prices on the day (D256): the card's price per unit is the guest price of its host's stops on it
  const agreedWith = company ? { ...company, onDate: input.date } : opts.agreed ?? null
  const cardPrices = agreedWith ? await linkPrices(agreedWith, agreedWith.onDate) : new Map<string, number>()
  const onCard = (p: { id: string, organizationId: string }) => p.organizationId === agreedWith?.organizationId && cardPrices.has(p.id)
  // Rides priced by the trip (#1121, D531): from their owner's cars and the road, for the places on the stop
  if (asked.some(x => x.trip && !bySlug.get(x.product)?.tripPriced)) throw createError({ statusCode: 400, statusMessage: 'Only a ride priced by the trip has places.' })
  const rides = await priceRides(asked.flatMap((x) => {
    const p = bySlug.get(x.product)
    return p?.tripPriced ? [{ slug: p.slug, supplierOrganizationId: p.supplierOrganizationId, vehicle: p.vehicle, seats: p.maxGuests!, markupPercent: p.markupPercent, guests: Math.min(x.guests ?? input.guests, input.guests), date: addDaysIso(input.date, Math.min(x.day, lastDay)), ask: x.trip ?? null, kept: opts.trips?.get(p.slug) ?? null }] : []
  }), opts.address)
  const taxSettings = (await getTaxSettings()).settings
  const fee = rides.size ? feeRate(await rulesNow(PAYSTACK_RULES)) : 0
  /** A company's agreed price for a car counts while it covers what this trip's owner is paid, our fee and the taxes (D223's floor), the host's own cars too; a longer trip costs its own price, and no trip costs a company more than anyone else */
  const ridePriceOf = (p: { id: string, organizationId: string, slug: string, kind: string }) => {
    const r = rides.get(p.slug)
    if (!r?.ok) return null
    if (r.kept || r.netPesewas == null || r.guestPesewas == null) return r.guestPesewas
    const card = onCard(p) ? cardPrices.get(p.id)! : null
    return card != null && card < r.guestPesewas && card >= floorPrice({ partnerPesewas: r.netPesewas, taxes: taxesFor(p.kind, taxSettings), fee }) ? card : r.guestPesewas
  }
  const priceOf = (p: { id: string, organizationId: string, slug: string, kind: string, tripPriced: boolean, guestPricePesewas: number | null }) => p.tripPriced ? ridePriceOf(p) : onCard(p) ? cardPrices.get(p.id)! : p.guestPricePesewas
  // A company's agreed price is for any night (D256, D313): its card price replaces the weekend and peak prices too
  const ratesOf = (p: Parameters<typeof stayRatesOf>[0] & { id: string, organizationId: string }) => {
    const rates = stayRatesOf(p)
    return rates && onCard(p) ? { ...rates, weekendPricePesewas: null, peakPricePesewas: null } : rates
  }
  // The link counts only when a stop is its host's: another host's day keeps its own prices and codes
  const companyHere = company && wanted.some(slug => bySlug.get(slug)?.organizationId === company.organizationId) ? company : null
  const stops: QuoteStop[] = wanted.map((slug) => {
    const item = fromBundle.get(slug)
    const p = bySlug.get(slug)
    if (!p) {
      return { product: slug, label: item!.label, priceBasis: null, guestPricePesewas: null, minGuests: 1, maxGuests: null, bookingMode: 'on_request', rules: [], exceptions: [], day: Math.min(dayOf.get(slug) ?? 0, lastDay), guests: shareOf.get(slug) }
    }
    const ride = rides.get(slug)
    const day = Math.min(dayOf.get(slug) ?? 0, lastDay)
    return {
      product: slug,
      label: ride?.ok ? `${item?.label ?? p.name}: ${ride.trip.from.name} to ${ride.trip.to.name}${ride.trip.waitHours ? ' and back' : ''}` : item?.label ?? p.name,
      ...(ride && !ride.ok ? { priceNote: ride.note } : {}),
      kind: p.kind,
      priceBasis: p.priceBasis as PriceBasis,
      guestPricePesewas: priceOf(p),
      minGuests: p.minGuests,
      maxGuests: p.maxGuests,
      ...(p.vehicle ? { unit: vehicleOf(p.vehicle) } : {}),
      minNights: p.minNights,
      rates: ratesOf(p),
      bookingMode: modeNow(item?.booking, p.instantPaused) ?? p.bookingMode,
      rules: rules.filter(r => r.productId === p.id).map(r => ({ daysOfWeek: r.daysOfWeek, startTimes: r.startTimes, capacityPerSlot: r.capacityPerSlot, validFrom: r.validFrom, validTo: r.validTo, minNights: r.minNights })),
      // A trip these cars don't make can't be booked that day, nor asked for
      exceptions: [...(ride && !ride.ok ? [{ onDate: addDaysIso(input.date, day), closed: true, capacity: null }] : []), ...exceptions.filter(x => x.productId === p.id).map(x => ({ onDate: x.onDate, closed: x.closed, capacity: x.capacity }))],
      day,
      guests: shareOf.get(slug)
    }
  })

  // Airport pick-ups (#540, D262): arrivals only on a published pick-up, within the group, the trip and the partner's children's seats
  const arrivals = new Map<string, Arrival[]>()
  const flights = asked.some(x => x.arrivals)
  const [pickupRules, dayRules, roadRules] = flights ? await Promise.all([rulesNow(PICKUP_RULES), rulesNow(DAY_RULES), rulesNow(ROAD_RULES)]) : [null, null, null]
  // Where each stop is, for the drive to the airport (#644), as the planner lays the day out
  const dayStops: LayoutStop[] = flights ? wanted.map((slug) => { const p = bySlug.get(slug); return { product: slug, label: fromBundle.get(slug)?.label ?? p?.name ?? slug, kind: (p?.kind ?? null) as StopKind | null, durationMinutes: null, day: dayOf.get(slug) ?? 0, out: p?.airportDropoff ?? false, place: p?.lat != null && p?.lng != null ? { lat: p.lat, lng: p.lng } : null } }) : []
  for (const x of asked) {
    if (!x.arrivals) continue
    // System → Planner's limits (#661, D275)
    if (x.arrivals.length > pickupRules!.maxArrivals) throw createError({ statusCode: 400, statusMessage: `One pick-up or drop-off takes at most ${pickupRules!.maxArrivals} flights. For more, use Ask a person at the top.` })
    if (x.arrivals.some(a => a.bags > pickupRules!.maxBags)) throw createError({ statusCode: 400, statusMessage: `At most ${pickupRules!.maxBags} big bags on one flight. For more, use Ask a person at the top.` })
    const p = bySlug.get(x.product)
    if (!(p?.airportPickup || p?.airportDropoff) || p.priceBasis !== 'car') throw createError({ statusCode: 400, statusMessage: 'Flights go only on an airport pick-up or drop-off.' })
    const out = p.airportDropoff
    if (x.arrivals.reduce((n, a) => n + a.people, 0) > input.guests) throw createError({ statusCode: 400, statusMessage: `More people ${out ? 'fly home' : 'land'} than are in the group. Make the group bigger, or take someone off a flight.` })
    const list: Arrival[] = []
    for (const [i, a] of x.arrivals.entries()) {
      if (a.childSeats > a.people) throw createError({ statusCode: 400, statusMessage: 'More children\'s seats than people on a flight.' })
      const seats = childSeatsProblem(a.childSeats, p.childSeats)
      if (seats) throw createError({ statusCode: 400, statusMessage: seats })
      const at = isClock(a.at) ? a.at : ''
      const ride = opts.rides?.get(x.product)?.[i]
      const said = { flight: normaliseFlight(a.flight) ?? '', at, people: a.people, childSeats: a.childSeats, bags: a.bags }
      if (!out) {
        list.push({ ...said, day: Math.min(a.day ?? x.day, lastDay), ...(a.share ? { share: true as const } : {}), ...(ride ? { ride } : {}) })
        continue
      }
      // A flight home (#644): the line is for the day its car leaves, at the time the car does
      const flightDay = Math.min(a.day ?? lastDay, lastDay + 1)
      if (!at) {
        list.push({ ...said, day: Math.min(flightDay, lastDay), out: true })
        continue
      }
      const car = opts.bookedCars?.get(x.product)?.[i] ?? carHome(dayStops, { at, day: flightDay }, p.dropoffLeadMinutes ?? pickupRules!.leadMinutes, lastDay, dayRules!, roadRules!)
      const wrong = departureProblem(car, lastDay)
      if (wrong) throw createError({ statusCode: 400, statusMessage: wrong })
      list.push({ ...said, day: car.day, out: true, carAt: car.at, ...(flightDay > car.day ? { nextDay: true as const } : {}) })
    }
    arrivals.set(x.product, list)
  }
  for (const s of stops) {
    const list = arrivals.get(s.product)
    if (list) {
      s.arrivals = list.map(a => ({ day: a.day, people: a.people, childSeats: a.childSeats, bags: a.bags, ...(a.share ? { share: a.share, at: a.at } : {}), ...(a.ride ? { ride: a.ride } : {}) }))
      // A booking being moved shares what it shared, and nothing new
      s.shareMinutes = opts.rides ? 0 : pickupRules!.shareMinutes
      s.childSeats = bySlug.get(s.product)!.childSeats
      s.bagsPerCar = bySlug.get(s.product)!.bagsPerCar ?? opts.bagsPerCar ?? pickupRules!.bagsPerCar
    }
  }

  const stays = stops.filter(s => s.priceBasis === 'night')
  // Nights already sold or held, and those the rooms sharing a stay's space have taken (#274, D314). One after another,
  // so a whole and its own part on one trip can't both be open: the second is full
  if (stays.some(s => s.rules.length)) {
    let space = await readStaySpace(db, stays.map(s => bySlug.get(s.product)!.id), input.date, lastDate, ignore)
    for (const s of stays) {
      const id = bySlug.get(s.product)!.id
      const from = Math.min(Math.max(0, s.day ?? 0), lastDay)
      const nights = Array.from({ length: Math.max(1, lastDay - from) }, (_, n) => addDaysIso(input.date, from + n))
      s.taken = takenByNight(space, id, nights)
      const rooms = s.maxGuests ? Math.ceil((s.guests ? Math.min(s.guests, input.guests) : input.guests) / s.maxGuests) : 1
      space = takeNights(space, id, nights, rooms)
    }
  }

  // Departures already sold or held, from the slots booking reads (#734, D332): a sold-out one says so before the guest tries to book
  const departing = stops.filter(s => s.priceBasis && s.priceBasis !== 'night' && s.rules.length)
  if (departing.length) {
    const free = await readDepartures(db, departing.map(s => bySlug.get(s.product)!.id), input.date, lastDate, ignore)
    for (const s of departing) s.free = free.get(bySlug.get(s.product)!.id)
  }

  // Stays shared out between units must give every guest a bed: the shares add up to the group (#207)
  if (stays.some(s => s.guests) && (stays.some(s => !s.guests) || stays.reduce((n, s) => n + s.guests!, 0) !== input.guests)) {
    throw createError({ statusCode: 400, statusMessage: 'When the group is shared between stays, the shares must add up to everyone.' })
  }

  // An offer code (#275, D100): checked against its row and how many bookings already carry it
  const code = input.code ? normaliseCode(input.code) : ''
  // The company's agreed prices take no money off on top (D256)
  let promo: PromoOutcome | null = companyHere
    ? null
    : input.code
      ? code ? await checkPromo(code, t.slug, today, input.date) : { ok: false, code: '', reason: 'unknown' }
      : input.ref ? await checkAffiliateLink(input.ref) : null
  const terms = { date: input.date, guests: input.guests, nights: input.nights, depositPercent: policy?.depositPercent ?? 100, balanceDaysBefore: policy?.balanceDaysBefore ?? null, today }
  let quote = quoteDay(stops, terms)
  // A day that books as a request (the host prices it: a big group, or an occasion by quote) takes no code (D100, #408),
  // the same rule submit holds places by, so the quote never shows money off that the booking won't give
  const { quoteAboveGuests } = await rulesNow(HOST_BOOKING_RULES, await hostOfDay(wanted, bySlug))
  const hostPrices = startingStatus(quote, t.bookingMode, quoteAboveGuests) === 'requested'
  // A code with a minimum spend for this occasion applies only from that total, before it comes off (#445, D126);
  // a day the host prices keeps its own message, since spending more wouldn't help
  if (promo && !hostPrices) promo = promoAtTotal(promo, quote.totalPesewas)
  // A founding guest's invitation (#65, D315): its percent of what the host's own rooms cost on this trip
  if (promo?.ok && promo.founding) {
    const { percentOff, hostIds } = promo.founding
    const rooms = quote.lines.reduce((n, l) => {
      const p = bySlug.get(l.product)
      return p?.priceBasis === 'night' && p.supplierOrganizationId === p.organizationId && (!hostIds || hostIds.includes(p.organizationId)) ? n + (l.amountPesewas ?? 0) : n
    }, 0)
    promo = rooms > 0 ? { ...promo, amountPesewas: foundingOff(rooms, percentOff) } : { ok: false, code: promo.code, reason: 'no_room' }
  }
  // The code's full amount, as advertised (#275, D100); a guest always pays at least a cedi, so a booking always has something to charge
  if (promo?.ok && quote.totalPesewas != null && !hostPrices) {
    const off = Math.max(0, Math.min(promo.amountPesewas, quote.totalPesewas - 100))
    if (off > 0) quote = quoteDay(stops, { ...terms, discountPesewas: off })
  }

  const products = new Map<string, PlannedProduct>()
  for (const [slug, p] of bySlug) {
    products.set(slug, {
      id: p.id,
      organizationId: p.organizationId,
      supplierOrganizationId: p.supplierOrganizationId,
      slug,
      kind: p.kind,
      lat: p.lat,
      lng: p.lng,
      name: p.name,
      priceBasis: p.priceBasis as PriceBasis,
      guestPricePesewas: priceOf(p),
      maxGuests: p.maxGuests,
      bookingMode: modeNow(fromBundle.get(slug)?.booking, p.instantPaused) ?? p.bookingMode,
      hasSchedule: rules.some(r => r.productId === p.id),
      dailyInstantAllotment: p.dailyInstantAllotment,
      ownTerms: ownTerms(p.partnerCancellation),
      airportPickup: !!p.airportPickup && p.priceBasis === 'car',
      airportDropoff: !!p.airportDropoff && p.priceBasis === 'car',
      ride: p.ride,
      tripPriced: p.tripPriced,
      ...partnerSide(tripSide(p, rides.get(slug)), quote.lines.find(l => l.product === slug), quote.nights)
    })
  }

  // The taxes in this price (#549, D215): prices include them; the breakdown says how much of each
  const taxes = taxBreakdown(quote.lines.map(l => ({ kind: l.kind, amountPesewas: l.amountPesewas })), quote.discountPesewas, taxSettings)

  return {
    theme: { id: t.id, slug: t.slug, bookingMode: t.bookingMode, splitPays: t.splitPays === 'deposit' ? 'deposit' : 'full' },
    taxes,
    taxSettings,
    policy: policy ? { ...policy, refundTiers: policy.refundTiers ?? [], wording: policy.wording ?? {} } : null,
    quote,
    stops,
    products,
    today,
    arrivals,
    trips: new Map([...rides].flatMap(([slug, r]) => r.ok ? [[slug, r.trip] as const] : [])),
    hostPrices,
    quoteAboveGuests,
    company: companyHere ? { ...companyHere, carded: wanted.some(slug => { const p = bySlug.get(slug); return !!p && p.organizationId === companyHere.organizationId && cardPrices.has(p.id) }) } : null,
    // Applied only when the code is good and the day is fully priced
    promo: promo && { ...promo, applied: promo.ok && quote.discountPesewas > 0, message: promo.ok ? (hostPrices && quote.totalPesewas != null ? HOST_PRICES_CODE : null) : promoMessage(promo.reason, promo.minSpendPesewas, promo.dates) }
  }
}

/** A ride priced by the trip pays its owner what the car's own price came to (D528), whatever the agreement says of other products */
const tripSide = <T extends { tripPriced: boolean, netRatePesewas: number | null, rateBasis: string | null }>(p: T, r: PricedRide | undefined): T => p.tripPriced ? { ...p, rateBasis: 'net_rate', netRatePesewas: r?.ok ? r.netPesewas : null } : p

const LIVE_STATUSES = ['awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed']

/**
 * How many bookings already carry a code: live ones (a hold waiting for
 * payment counts until it runs out, sweep or not), completed ones, and ones
 * the guest cancelled that kept something. A hold that ran out, a quote
 * request, or a booking a partner turned down or that was refunded in full
 * gives its use back (#275, D100).
 */
export const promoUses = (db: Pick<ReturnType<typeof getAdminDB>, 'execute'>, code: string, excludeBookingId?: string) => usesOf(db, sql`promo_code = ${code}`, excludeBookingId)

/** Whether a booking counts as a use of its code, for the counts and the lists alike */
export const countsAsUse = sql`(status in (${sql.join(LIVE_STATUSES.map(s => sql`${s}`), sql`, `)})
        or (status = 'awaiting_payment' and hold_expires_at > now())
        or (status = 'cancelled' and cancel_reason = 'guest'))`

async function usesOf(db: Pick<ReturnType<typeof getAdminDB>, 'execute'>, which: SQL, excludeBookingId?: string) {
  const r = await db.execute(sql`
    select count(*)::int as n from booking
    where ${which}
      and ${countsAsUse}
      ${excludeBookingId ? sql`and id <> ${excludeBookingId}::uuid` : sql``}`)
  return Number((r.rows[0] as { n: number }).n)
}

/**
 * A code's outcome for an occasion today, from its row and its uses. A
 * friend's referral code (#62, D171) takes its amount and minimum from the
 * settings, for any occasion, as long as referral codes are on; whether it
 * is the guest's first booking and not the owner's own is checked at submit,
 * where the contact is known.
 */
export async function checkPromo(code: string, themeSlug: string, today: string, arrives: string): Promise<PromoOutcome> {
  const db = getAdminDB()
  const [row] = await db.select().from(promoCode).where(eq(promoCode.code, code)).limit(1)
  if (row?.founding) return checkFounding(row, arrives)
  if (row && row.kind === 'referral') {
    const r = (await getCodeSettings()).settings.referral
    const rule = { ...row, active: row.active && r.enabled, amounts: { [themeSlug]: r.friendOffPesewas }, minSpend: { [themeSlug]: r.friendMinPesewas }, maxUses: REFERRAL_USES }
    const out = promoOutcome(rule, { code, theme: themeSlug, today, uses: 0 })
    // No count of uses left to show: each friend's first booking is checked at submit
    return out.ok ? { ...out, left: null } : out
  }
  if (row && row.kind !== 'offer') return promoOutcome(null, { code, theme: themeSlug, today, uses: 0 })
  // Uses are only counted for a code that could still apply
  const uses = row ? await promoUses(db, code) : 0
  return promoOutcome(row ?? null, { code, theme: themeSlug, today, uses })
}

/**
 * A founding guest's invitation (#65, D315): one booking each, while the
 * offer is on, for an arrival in its first weeks, and only until the stays
 * it is capped at are taken. The amount follows once the day is priced.
 */
async function checkFounding(row: { code: string, label: string, active: boolean }, arrives: string): Promise<PromoOutcome> {
  const f = (await getCodeSettings()).settings.founding
  const to = foundingUntil(f)
  if (!row.active || !f.enabled || !f.startsOn || !to) return { ok: false, code: row.code, reason: 'unknown' }
  const db = getAdminDB()
  if (await promoUses(db, row.code) > 0 || await foundingStays(db) >= f.maxStays) return { ok: false, code: row.code, reason: 'used_up' }
  if (arrives < f.startsOn || arrives > to) return { ok: false, code: row.code, reason: 'other_dates', dates: { from: f.startsOn, to } }
  return { ok: true, code: row.code, label: row.label, amountPesewas: 0, left: null, minSpendPesewas: null, founding: { percentOff: f.percentOff, hostIds: f.hostIds, asks: f.asks } }
}

/** Bookings that carry any founding invitation, counted as one code's uses are */
export const foundingStays = (db: Pick<ReturnType<typeof getAdminDB>, 'execute'>, excludeBookingId?: string) => usesOf(db, sql`promo_code in (select code from promo_code where founding)`, excludeBookingId)

/** A referral code has no use limit of its own: each friend's first booking is checked at submit */
const REFERRAL_USES = 1_000_000

/**
 * Money off for arriving by an affiliate's link (#62, D171): only with
 * affiliate links on, an amount set, the affiliate active and the first
 * click inside the link window. Anything else prices the day as it is,
 * silently: a link is not a code the guest typed.
 */
export async function checkAffiliateLink(ref: { slug: string, days: number }): Promise<PromoOutcome | null> {
  const a = (await getCodeSettings()).settings.affiliate
  if (!a.enabled || a.guestOffPesewas <= 0 || ref.days >= a.linkDays) return null
  const [row] = await getAdminDB().select({ id: affiliate.id, name: affiliate.name }).from(affiliate).where(and(eq(affiliate.slug, ref.slug), eq(affiliate.active, true), isNull(affiliate.organiserId))).limit(1)
  if (!row) return null
  return { ok: true, code: '', label: `${row.name}'s link`, amountPesewas: a.guestOffPesewas, left: null, minSpendPesewas: null, affiliateId: row.id }
}

/**
 * What the partner is paid per unit and keeps on a cancellation, from its
 * agreement (#46, D124); nothing for the host's own products. A stay's nights
 * are paid at their own rates (#209, D313), whatever the guest or a company's
 * card paid: with more than one rate the line has a total, and the unit rate
 * is its average, for show.
 */
export function partnerSide(p: Partial<Parameters<typeof stayRatesOf>[0]> & { weekendRatePesewas?: number | null, peakRatePesewas?: number | null, organizationId: string, supplierOrganizationId: string, rateBasis: string | null, netRatePesewas: number | null, guestPricePesewas: number | null, commissionPercent: number | null, agreementCommission: number | null, partnerCancellation: CancellationTier[] | null, agreementScale: CancellationTier[] | null }, line?: QuoteLine, nights = 1) {
  if (p.supplierOrganizationId === p.organizationId) return { unitNetPesewas: null, netPesewas: null, partnerTerms: null }
  const unitAt = (netRatePesewas: number | null, guestPricePesewas: number | null) => partnerUnitPesewas({ rateBasis: p.rateBasis ?? 'net_rate', netRatePesewas, guestPricePesewas, commissionPercent: p.commissionPercent ?? p.agreementCommission })
  const weekday = unitAt(p.netRatePesewas, p.guestPricePesewas)
  const stayNights = line ? Math.max(1, nights - line.day) : 0
  const paid = line && p.priceBasis === 'night'
    ? nightsNet(
        { weekday, weekend: unitAt(p.weekendRatePesewas ?? null, p.weekendGuestPricePesewas ?? null), peak: unitAt(p.peakRatePesewas ?? null, p.peakGuestPricePesewas ?? null) },
        stayRatesOf({ priceBasis: p.priceBasis ?? null, weekendNights: p.weekendNights ?? null, weekendGuestPricePesewas: p.weekendGuestPricePesewas ?? null, peakGuestPricePesewas: p.peakGuestPricePesewas ?? null, peakDates: p.peakDates ?? null, peakMinNights: p.peakMinNights ?? null }),
        Array.from({ length: stayNights }, (_, n) => addDaysIso(line.date, n)),
        line.units == null ? null : line.units / stayNights
      )
    : { unitNetPesewas: weekday, netPesewas: null }
  return {
    ...paid,
    partnerTerms: p.partnerCancellation?.length ? p.partnerCancellation : (p.agreementScale ?? null)
  }
}
