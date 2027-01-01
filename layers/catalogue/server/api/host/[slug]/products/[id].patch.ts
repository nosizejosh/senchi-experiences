import { fieldsChanged } from '~~/layers/activity/shared/utils/activity'
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { partnership, product, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { meetAtTheirGate } from '../../../../../../gates/server/utils/gates'
import { huntProductProblem } from '~~/layers/trails/server/utils/huntTicketGuard'
import { trace } from '~~/layers/activity/server/utils/trace'
import { PERCENT_RULES, percentProblem, scaleProblem } from '../../../../../shared/utils/percentRules'
import { agreedPrices, keepUnitChange, lockCardCompanies } from '../../../../../../booking/server/utils/rateCards'
import { requireTwoStep } from '../../../../../../booking/server/utils/twoStep'
import { bookableThemesWith } from '../../../../../../themes/server/utils/themeAdmin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { VEHICLE_KINDS } from '../../../../../shared/utils/vehicles'
import { agreementBlocks, newRateBlocks } from '../../../../../../field/server/utils/agreementGate'
import { RIDE_RULES } from '../../../../../shared/utils/ridePriceRules'
import { feeRate, PAYSTACK_RULES } from '../../../../../../booking/shared/utils/termsFeesRules'

/**
 * PATCH /api/host/:slug/products/:id — edit a product (#28). The guest
 * price is only ever worked out here from the rate and markup
 * (guestPricePesewas, shared/utils/pricing.ts), when either changes (D327);
 * the request can't set it.
 * Ticking "tested" records today's date and who ticked it. Publishing is
 * refused with reasons until every check passes; the database enforces the
 * same rule. Saving one already on sale is refused only for what the save
 * itself would break (saveBlockers(), #618, D281).
 *
 * A save that changes the price (what guests pay, or anything it is worked
 * out from) asks for two-step sign-in, a reason and `seenAt`, and is kept in
 * the product's price history (#710, D326). Forward only: a booking already
 * made has its own copy of its prices. So does a new unit on a draft that is
 * on a company's rate card, and the company's price history says so (#920, D411).
 */
const money = z.number().int().min(0).max(100_000_000).nullable()
const lines = z.array(z.string().trim().min(1).max(160)).max(20)
const body = z.object({
  name: z.string().trim().min(3).max(100).optional(),
  description: z.string().trim().max(1200).nullable().optional(),
  kind: z.enum(['experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on']).optional(),
  priceBasis: z.enum(['per_person', 'group', 'car', 'night']).optional(),
  bookingMode: z.enum(['instant', 'on_request', 'quote']).optional(),
  showPlaces: z.boolean().optional(),
  netRatePesewas: money.optional(),
  publicPricePesewas: money.optional(),
  markupPercent: z.number().min(0).max(300).optional(),
  rateIsEstimate: z.boolean().optional(),
  included: lines.optional(),
  excluded: lines.optional(),
  /** Photos by link (#193), and those a partner uploaded that it already has (#744); checked by cleanPhotos below */
  photos: z.array(z.unknown()).max(20).optional(),
  /** Places to look around (#137); checked by cleanScenes below */
  scenes: z.array(z.unknown()).max(20).optional(),
  meetingPoint: z.string().trim().max(200).nullable().optional(),
  durationMinutes: z.number().int().min(5).max(60 * 24 * 14).nullable().optional(),
  /** Where it happens (#135, #131): both or neither */
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  /** Outdoors, and the partner's lines for a weather warning (#135, D181) */
  outdoors: z.boolean().optional(),
  /** A photographer: the partner delivers photos to the group's album (#587) */
  deliversPhotos: z.boolean().optional(),
  weatherRainMm: z.number().min(0.1).max(100).nullable().optional(),
  weatherWindKmh: z.number().int().min(1).max(200).nullable().optional(),
  minGuests: z.number().int().min(1).max(500).optional(),
  maxGuests: z.number().int().min(1).max(500).nullable().optional(),
  /** Stays: the fewest nights, whatever the arrival day (#215) */
  minNights: z.number().int().min(1).max(30).optional(),
  /** Stays: weekend and peak rates over the product's own, which is the weekday rate (#209, D313), in the same basis; null takes a rate off */
  weekendRatePesewas: money.optional(),
  peakRatePesewas: money.optional(),
  /** Checked by cleanWeekendNights and cleanPeakDates below */
  weekendNights: z.array(z.number()).max(20).optional(),
  peakDates: z.array(z.unknown()).max(200).optional(),
  peakMinNights: z.number().int().min(1).max(30).nullable().optional(),
  /** Stays: the whole this one is a part of (#274, D314), or null for a stay of its own; checked below */
  partOfProductId: z.string().uuid().nullable().optional(),
  /** A car transfer that picks up from the airport (#540, D262): big bags a car (4 when null) and children's seats (null: not said, 0: none) */
  airportPickup: z.boolean().optional(),
  bagsPerCar: z.number().int().min(1).max(20).nullable().optional(),
  childSeats: z.number().int().min(0).max(20).nullable().optional(),
  /** The partner's minutes from landing to the car leaving (45 when null) */
  pickupWaitMinutes: z.number().int().min(0).max(180).nullable().optional(),
  /** A car transfer to the airport for the flight home (#644, D298), and how long before the flight it gets there */
  airportDropoff: z.boolean().optional(),
  dropoffLeadMinutes: z.number().int().min(60).max(360).nullable().optional(),
  /** A car transfer's vehicle, and the ride it is one choice for (#1012, D419) */
  vehicle: z.enum(VEHICLE_KINDS).nullable().optional(),
  ride: z.string().trim().max(60).transform(r => r.replace(/\s+/g, ' ') || null).nullable().optional(),
  /** A car transfer whose places follow its supplier's own list of cars (#1118, D527) */
  fromFleet: z.boolean().optional(),
  /** Priced trip by trip from those cars' own prices (#1121, D531) */
  tripPriced: z.boolean().optional(),
  noticeHours: z.number().int().min(0).max(24 * 60).optional(),
  dailyInstantAllotment: z.number().int().min(0).max(1000).optional(),
  needsLicence: z.boolean().optional(),
  /** The partner checks it needs in date (#136, D166); a host's own product needs none */
  requiredChecks: z.array(z.enum(CHECK_KIND_KEYS)).max(CHECK_KIND_KEYS.length).optional(),
  rateInWriting: z.boolean().optional(),
  termsOnFile: z.boolean().optional(),
  /** Kept by the server from the required checks since #136; ignored if sent */
  licenceOnFile: z.boolean().optional(),
  tested: z.boolean().optional(),
  /** The partner's own cancellation terms from Schedule A (D62): what the partner keeps by days before; null for the booking's terms */
  partnerCancellation: z.array(z.object({ minDaysBefore: z.number().int().min(0).max(90), partnerKeepsPercent: z.number().min(0).max(100) })).min(1).max(6).nullable().optional(),
  /** Stays: who it suits (#208, D263); checked by cleanStayFit below */
  stayFit: z.object({
    suits: z.array(z.string().max(80)).max(40).optional(),
    feel: z.array(z.string().max(20)).max(7).optional(),
    band: z.string().max(10).nullable().optional(),
    together: z.string().max(60).nullable().optional(),
    comfortableFor: z.number().int().nullable().optional(),
    adultsOnly: z.boolean().optional(),
    cots: z.number().int().nullable().optional()
  }).optional(),
  status: z.enum(['draft', 'published', 'unpublished']).optional(),
  /** When the product the page loaded was last saved: another save since (a partner's change taken on, #138) is never undone by an old page */
  seenAt: z.iso.datetime().optional(),
  /** Work the guest price out again from the same rate, after Paystack's fee or the agreement changed (#710) */
  reprice: z.boolean().optional(),
  /** The companies' rate cards the page said a new unit changes (#920): any other, and nothing is saved */
  agreedSeen: z.array(z.string().uuid()).max(500).optional(),
  /** Why the price changes (#710): needed only when it does */
  reason: z.string().trim().max(300).optional()
})

export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the form' })
  const { tested, photos, scenes, licenceOnFile: _ticked, stayFit, weekendNights, peakDates, seenAt, reason, reprice, agreedSeen = [], ...input } = parsed.data
  if (input.requiredChecks) input.requiredChecks = [...new Set(input.requiredChecks)]
  if (scenes) {
    const checked = cleanScenes(scenes)
    if ('error' in checked) throw createError({ statusCode: 400, statusMessage: checked.error })
    Object.assign(input, { scenes: checked.scenes })
  }
  if (input.partnerCancellation) {
    const steps = [...input.partnerCancellation].sort((a, b) => b.minDaysBefore - a.minDaysBefore)
    if (new Set(steps.map(s => s.minDaysBefore)).size !== steps.length) throw createError({ statusCode: 400, statusMessage: 'Each step of the cancellation terms needs its own number of days' })
    if (steps.at(-1)!.minDaysBefore !== 0) throw createError({ statusCode: 400, statusMessage: 'The cancellation terms need a step for 0 days (the last days before the trip)' })
    input.partnerCancellation = steps
  }
  const db = getAdminDB()

  const [p] = await db.select().from(product).where(and(eq(product.id, id), eq(product.organizationId, org.id))).limit(1)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  const stale = () => createError({ statusCode: 409, statusMessage: 'This changed since you opened it. Reload the page, then make your change again.' })
  if (seenAt && p.updatedAt.toISOString() !== new Date(seenAt).toISOString()) throw stale()
  // Whole percents inside System → Bookings' bounds (#1084); one already kept is left alone
  const percents = await rulesNow(PERCENT_RULES)
  const wrong = percentProblem('markup', input.markupPercent, percents, [p.markupPercent]) ?? scaleProblem(input.partnerCancellation, percents, p.partnerCancellation as Array<{ minDaysBefore: number, partnerKeepsPercent: number }> | null)
  if (wrong) throw createError({ statusCode: 422, statusMessage: wrong })
  // Links, and the partner's own uploads already on it (#744): any other address of ours is refused
  if (photos) {
    const checked = cleanPhotos(photos, (p.photos ?? []).map(x => x.src))
    if ('error' in checked) throw createError({ statusCode: 400, statusMessage: checked.error })
    Object.assign(input, { photos: checked.photos })
  }
  const [deal] = p.partnershipId
    ? await db.select({ rateBasis: partnership.rateBasis, status: partnership.status }).from(partnership).where(eq(partnership.id, p.partnershipId)).limit(1)
    : []

  const next = { ...p, ...input }
  // The space it shares (#274, D314)
  const partsWrong = await partsProblem(db, p, next)
  if (partsWrong) throw createError({ statusCode: 400, statusMessage: partsWrong })
  // Weekend nights and peak dates (#209, D313)
  if (weekendNights) {
    const checked = cleanWeekendNights(weekendNights)
    if ('error' in checked) throw createError({ statusCode: 400, statusMessage: checked.error })
    next.weekendNights = checked.nights
  }
  if (peakDates) {
    const checked = cleanPeakDates(peakDates)
    if ('error' in checked) throw createError({ statusCode: 400, statusMessage: checked.error })
    next.peakDates = checked.dates
  }
  // Who a stay suits (#208, D263): any occasion there is, or one it already names; only on a stay
  if (stayFit) {
    if (next.kind !== 'stay_night') throw createError({ statusCode: 400, statusMessage: 'Only a night\'s stay has who it suits' })
    const themes = (await db.select({ slug: theme.slug }).from(theme)).map(t => t.slug)
    const checked = cleanStayFit(stayFit, [...themes, ...(p.stayFit?.suits ?? [])], next.maxGuests)
    if ('error' in checked) throw createError({ statusCode: 400, statusMessage: checked.error })
    next.stayFit = checked.fit
  }
  if (tested === true && !p.testedOn) Object.assign(next, { testedOn: new Date().toISOString().slice(0, 10), testedBy: user.id })
  if (tested === false) Object.assign(next, { testedOn: null, testedBy: null })
  if (next.maxGuests != null && next.maxGuests < next.minGuests) throw createError({ statusCode: 400, statusMessage: 'Maximum guests is below the minimum' })
  if ((next.lat == null) !== (next.lng == null)) throw createError({ statusCode: 400, statusMessage: 'Give both latitude and longitude, or neither' })
  if (next.airportPickup && (next.kind !== 'transfer' || next.priceBasis !== 'car')) throw createError({ statusCode: 400, statusMessage: 'Only a transfer priced by the car can pick up from the airport' })
  if (next.airportDropoff && (next.kind !== 'transfer' || next.priceBasis !== 'car')) throw createError({ statusCode: 400, statusMessage: 'Only a transfer priced by the car can drop off at the airport' })
  if (next.kind !== 'transfer' || next.priceBasis !== 'car') Object.assign(next, { vehicle: null, ride: null, fromFleet: false, tripPriced: false })
  if (!next.fromFleet) next.tripPriced = false
  if (next.tripPriced && (next.airportPickup || next.airportDropoff)) throw createError({ statusCode: 400, statusMessage: 'An airport pick-up or drop-off has a price of its own. Untick it, or Priced by the trip' })
  if (next.ride && next.ride.length < 2) throw createError({ statusCode: 400, statusMessage: 'Name the ride, such as "Ride back to Accra"' })
  if (next.ride && !next.maxGuests) throw createError({ statusCode: 400, statusMessage: 'Say how many people the vehicle takes (Max guests), so guests can choose it' })
  if (next.fromFleet && !next.maxGuests) throw createError({ statusCode: 400, statusMessage: 'Say how many people the vehicle takes (Max guests), so it can be matched with the owner\'s cars' })
  if (next.airportPickup && next.airportDropoff) throw createError({ statusCode: 400, statusMessage: 'A pick-up and a drop-off are two products, so each has its own price and flight' })

  // A public hunt on sale keeps how it was sold, and a sponsor's name never gets onto bookings (#1114)
  const huntWrong = await huntProductProblem(db, p, next)
  if (huntWrong) throw createError({ statusCode: 409, statusMessage: huntWrong })

  // Paystack's fee from System → Payments (#659)
  const fee = feeRate(await rulesNow(PAYSTACK_RULES))
  // Priced by the trip (#1121, D531), its own price is only the least one can cost, for "from": each booking is priced by planDay().
  // Kept as it was until the tick, or a new price, asks for it: a car's own price changing is no reason to ask why a product's did
  if (next.tripPriced) Object.assign(next, { netRatePesewas: p.tripPriced && p.netRatePesewas != null && !reprice ? p.netRatePesewas : await leastForTrip(next), publicPricePesewas: null })
  const basis = next.tripPriced ? 'net_rate' : deal?.rateBasis ?? 'net_rate'
  const priceAt = (rate: number | null) => guestPricePesewas({ rateBasis: basis, netRatePesewas: rate, publicPricePesewas: rate, markupPercent: next.markupPercent }, fee)
  next.guestPricePesewas = priceAt(basis === 'commission' ? next.publicPricePesewas : next.netRatePesewas)
  // The weekend and peak nights' guest prices, worked out the same way (#209); a product not priced by the night has none
  if (next.priceBasis !== 'night') {
    if (input.weekendRatePesewas != null || input.peakRatePesewas != null || input.peakMinNights != null) throw createError({ statusCode: 400, statusMessage: 'Only a product priced by the night has weekend and peak rates' })
    Object.assign(next, { weekendRatePesewas: null, peakRatePesewas: null, peakMinNights: null })
  }
  next.weekendGuestPricePesewas = priceAt(next.weekendRatePesewas)
  next.peakGuestPricePesewas = priceAt(next.peakRatePesewas)
  // A save that touches no price never moves what guests pay (#710, D327): a new Paystack fee or agreement
  // reaches it when its price is changed or worked out again, or when it goes on sale
  const goingOnSale = next.status === 'published' && p.status !== 'published'
  if (p.guestPricePesewas != null && !reprice && !goingOnSale && !priceInputsChanged(p, next)) {
    Object.assign(next, { guestPricePesewas: p.guestPricePesewas, weekendGuestPricePesewas: p.weekendGuestPricePesewas, peakGuestPricePesewas: p.peakGuestPricePesewas })
  }
  const ratesProblem = stayRatesProblem({ weekday: next.guestPricePesewas, weekend: next.weekendGuestPricePesewas, peak: next.peakGuestPricePesewas, peakDates: next.peakDates })
  if (ratesProblem) throw createError({ statusCode: 422, statusMessage: ratesProblem })

  // The partner's checks (#136, D166): a product with none to require (the host's own) requires none;
  // "licence on file" now means every required check is in date today
  if (!p.partnershipId && next.requiredChecks.length) throw createError({ statusCode: 400, statusMessage: 'Your own products need no partner checks' })
  const kept = p.partnershipId ? (await keptChecks(org.id, [p.supplierOrganizationId])).get(p.supplierOrganizationId) ?? [] : []
  const checkProblems = p.partnershipId ? checkBlockers(next, kept, ghanaToday()) : ownProductProblems(next)
  next.licenceOnFile = next.needsLicence && !checkProblems.length

  // A trip somebody booked was sold one way, and a move prices it that way again (#1121, D531)
  if (next.tripPriced !== p.tripPriced && await bookedAhead(p.id)) throw createError({ statusCode: 409, statusMessage: 'Somebody has booked this for a day to come, so how it is priced can\'t change. Make a new product for the other way.' })

  if (next.status === 'published') {
    // One already on sale keeps a blocker it had, never gains one (#618, D281); a partner's checks are always looked at again
    const facts = { licenceOnFile: true, partnershipStatus: deal?.status ?? null }
    const noCars = next.fromFleet && !(await fleetCarsFor(db, next))
    const blockers = [...saveBlockers({ ...p, ...facts }, { ...next, ...facts }), ...checkProblems, ...(noCars ? [NO_CARS] : []), ...(next.tripPriced && !(p.status === 'published' && p.tripPriced) && (await rulesNow(RIDE_RULES)).sellTrips !== 'yes' ? [TRIPS_OFF] : []), ...(goingOnSale ? (await agreementBlocks([next])).values() : await newRateBlocks(p, next))]
    if (blockers.length) throw createError({ statusCode: 422, statusMessage: 'Not ready to publish', data: { blockers } })
  }

  // A new price is changed as a business rule is (#710, D267, D326)
  const newUnit = next.priceBasis !== p.priceBasis
  const onCards = newUnit ? await agreedPrices(db, p.id) : []
  const prices = pricesToExplain(p, next, onCards.length > 0)
  // Whoever saves has read whose agreed prices it changes; looked at again under the locks below
  const onOtherCards = (cards: { cardId: string }[]) => cards.some(c => !agreedSeen.includes(c.cardId))
  const cardsMoved = () => createError({ statusCode: 409, statusMessage: 'This is on a company\'s rate card that the page didn\'t show. Reload it, read what the agreed price becomes, then change it again.' })
  if (prices.length) {
    await requireTwoStep(user.id, 'change a price')
    // Before asking why: a page that didn't show the card has no box to say it in
    if (onOtherCards(onCards)) throw cardsMoved()
    if (!seenAt) throw createError({ statusCode: 400, statusMessage: 'Reload the page, then change the price again.' })
    if ((reason?.length ?? 0) < 3) throw createError({ statusCode: 400, statusMessage: 'Say why the price changes, in a few words (up to 300 characters).', data: { prices } })
  }
  await db.transaction(async (tx) => {
    if (newUnit) await lockCardCompanies(tx, p.id)
    // Another save may have finished since this one read the product
    const [now] = await tx.select({ updatedAt: product.updatedAt }).from(product).where(eq(product.id, p.id)).for('update').limit(1)
    if (now?.updatedAt.toISOString() !== p.updatedAt.toISOString()) throw stale()
    // Put on another card meanwhile: nobody has read that one, and its company isn't locked
    const agreed = newUnit ? await agreedPrices(tx, p.id) : []
    if (onOtherCards(agreed)) throw cardsMoved()
    await keepUnitChange(tx, { productId: p.id, to: next.priceBasis, cards: agreed, reason: reason ?? '', by: user.id })
    if (prices.length) await keepPriceChange(tx, p.id, { before: p, after: next, reason: reason!, userId: user.id })
    await tx.update(product).set({
      name: next.name, description: next.description, kind: next.kind, priceBasis: next.priceBasis, bookingMode: next.bookingMode, showPlaces: next.showPlaces,
      netRatePesewas: next.netRatePesewas, publicPricePesewas: next.publicPricePesewas, markupPercent: next.markupPercent,
      weekendRatePesewas: next.weekendRatePesewas, weekendGuestPricePesewas: next.weekendGuestPricePesewas, peakRatePesewas: next.peakRatePesewas, peakGuestPricePesewas: next.peakGuestPricePesewas,
      partOfProductId: next.partOfProductId,
      weekendNights: next.weekendNights, peakDates: next.peakDates, peakMinNights: next.peakMinNights,
      guestPricePesewas: next.guestPricePesewas, rateIsEstimate: next.rateIsEstimate, included: next.included, excluded: next.excluded, photos: next.photos, scenes: next.scenes,
      meetingPoint: next.meetingPoint, durationMinutes: next.durationMinutes, lat: next.lat, lng: next.lng, outdoors: next.outdoors, deliversPhotos: next.deliversPhotos, weatherRainMm: next.weatherRainMm, weatherWindKmh: next.weatherWindKmh, minGuests: next.minGuests, maxGuests: next.maxGuests, minNights: next.minNights,
      airportPickup: next.airportPickup, bagsPerCar: next.bagsPerCar, childSeats: next.childSeats, pickupWaitMinutes: next.pickupWaitMinutes, airportDropoff: next.airportDropoff, dropoffLeadMinutes: next.dropoffLeadMinutes, vehicle: next.vehicle, ride: next.ride, fromFleet: next.fromFleet, tripPriced: next.tripPriced,
      noticeHours: next.noticeHours, dailyInstantAllotment: next.dailyInstantAllotment, needsLicence: next.needsLicence,
      rateInWriting: next.rateInWriting, termsOnFile: next.termsOnFile, licenceOnFile: next.licenceOnFile, requiredChecks: next.requiredChecks,
      testedOn: next.testedOn, testedBy: next.testedBy, status: next.status, partnerCancellation: next.partnerCancellation, stayFit: next.stayFit
    }).where(eq(product.id, p.id))
    // One that guests go to now meets at its gate (#1307, D484)
    if (next.kind !== p.kind) await meetAtTheirGate(tx, p.id)
  })

  // A check archived while this was saving must not leave it on sale (D167): look again now it is written
  if (next.status === 'published' && next.requiredChecks.length) {
    const off = await unpublishOutOfDate({ hostId: org.id, actorId: user.id, reason: 'check changed while publishing' })
    if (off.some(x => x.id === p.id)) throw createError({ statusCode: 409, statusMessage: 'A check this product needs changed while you were publishing; it stays off sale', data: { blockers: off.find(x => x.id === p.id)!.blockers } })
  }

  // As many places as its owner has cars that can go (#1118); one taken off the road while this saved takes it off sale
  if (next.fromFleet) {
    const off = await syncFleetProducts({ productId: p.id, userId: user.id, reason: 'no car can go' })
    if (off.length) throw createError({ statusCode: 409, statusMessage: 'The last car that could go went off the owner\'s list while you were saving; it stays off sale', data: { blockers: [NO_CARS] } })
  }

  const action = next.status !== p.status ? `product.${next.status === 'published' ? 'publish' : next.status === 'unpublished' ? 'unpublish' : 'draft'}` : 'product.update'
  await trace({
    action,
    userId: user.id,
    subject: { type: 'product', id: p.id },
    facts: { guestPricePesewas: next.guestPricePesewas, ...(prices.length ? { reason } : {}) },
    change: fieldsChanged(p, next, [...Object.keys(parsed.data), 'guestPricePesewas', 'weekendGuestPricePesewas', 'peakGuestPricePesewas', 'partOfProductId'])
  })
  // Guests see the change on their next page load (#177)
  await clearPublicCaches()
  // Taken off sale while a bookable theme still names it: said back, the theme is flagged in System → Themes (#428, D135)
  const bookableThemes = p.status === 'published' && next.status !== 'published' ? await bookableThemesWith(p.slug, p.id) : []
  return { ok: true, guestPricePesewas: next.guestPricePesewas, weekendGuestPricePesewas: next.weekendGuestPricePesewas, peakGuestPricePesewas: next.peakGuestPricePesewas, status: next.status, bookableThemes }
})

/**
 * Why a stay can't be sold as part of another (#274, D314), or null. The
 * whole is another stay of the same host and the same supplier, itself no
 * part of anything; a stay with parts stays a stay and is part of nothing.
 */
async function partsProblem(db: ReturnType<typeof getAdminDB>, before: typeof product.$inferSelect, next: typeof product.$inferSelect): Promise<string | null> {
  const night = next.kind === 'stay_night' && next.priceBasis === 'night'
  if (before.kind === 'stay_night' && (!night || next.partOfProductId)) {
    const [part] = await db.select({ name: product.name }).from(product).where(eq(product.partOfProductId, before.id)).limit(1)
    if (part) return night ? `${part.name} is part of this one, so it can't be part of another` : `${part.name} is part of this one, so it has to stay a night's stay`
  }
  if (!next.partOfProductId) return null
  if (!night) return 'Only a night\'s stay priced by the night can be part of another'
  if (next.partOfProductId === before.id) return 'A stay can\'t be part of itself'
  const [whole] = await db.select({ kind: product.kind, priceBasis: product.priceBasis, supplier: product.supplierOrganizationId, partOf: product.partOfProductId, name: product.name })
    .from(product).where(and(eq(product.id, next.partOfProductId), eq(product.organizationId, before.organizationId))).limit(1)
  if (!whole || whole.kind !== 'stay_night' || whole.priceBasis !== 'night') return 'Choose one of your own stays as the whole'
  if (whole.supplier !== before.supplierOrganizationId) return `${whole.name} is another supplier's, so the two can't share a space`
  if (whole.partOf) return `${whole.name} is itself a part, so it can't have parts`
  return null
}
