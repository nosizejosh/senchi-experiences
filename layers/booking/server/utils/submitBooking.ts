import { randomBytes } from 'node:crypto'
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { booking, bookingLine, bookingNote, bookingPayer, hold, product, slot } from '~~/server/database/schema'
import type { BookingStatus } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { foundingStays, planDay, planRequest, promoUses } from '../../../catalogue/server/utils/planQuote'
import type { PlannedDay } from '../../../catalogue/server/utils/planQuote'
import { slotsFor } from '../../../catalogue/shared/utils/slots'
import { staysInstant } from '../../shared/utils/partner'
import { allocate, bookingCode, holdNeeds, lineStatus, overHoldCap, startingStatus, type LockedSlot } from '../../shared/utils/holds'
import { emptySpace, type StaySpace } from '../../shared/utils/staySpace'
import { lockSlotsAndKin, readSlots, readStaySpace } from './staySpace'
import { lockFounding } from './founding'
import { freshenFeeds } from './channelSync'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { BOOKING_RULES } from '../../shared/utils/bookingRules'
import { termsVersionNow } from './bookingWords'
import { LAUNCH_TERMS_RULES, launchTermsOf } from '../../shared/utils/termsFeesRules'
import { requestHash } from './bookingLink'
import { wishesNote } from '../../shared/utils/notes'
import { wishLine } from '../../../groups/shared/utils/groupPlan'
import { getSplitSettings } from './splitSettings'
import { cleanAttribution, cleanTag } from '../../shared/utils/attribution'
import { promoMessage } from '../../../catalogue/shared/utils/promo'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { OFFERS_AT_BOOKING, TERMS_CHANGED } from '../../../themes/shared/utils/wording'
import { isQuiet } from '../../../themes/shared/utils/occasions'
import { privacyVersionNow } from './privacyVersionNow'
import { getCodeSettings } from './codeSettings'
import { planEarnsFor } from '../../../organisers/server/utils/organiserShare'
import { rewardKept } from '../../../organisers/server/utils/organiserReward'
import { affiliateTerms, linkedAffiliate, referralRefusal } from './referrals'
import { affiliateCodeOf } from '../../shared/utils/codes'
import { arrivalMissing } from '../../../catalogue/shared/utils/pickup'
import { driveByRoad, type StopKind } from '../../../catalogue/shared/utils/dayLayout'
import { DAY_RULES, PICKUP_RULES, ROAD_RULES } from '../../../catalogue/shared/utils/plannerRules'

/** Ghana numbers as +233…; other countries with their + code. Null if it doesn't look like a phone number */
export const submitBody = planRequest.extend({
  /** The phone makes one per submission and resends it on retry (TRD Idempotency) */
  idempotencyKey: z.uuid(),
  contact: z.object({
    name: z.string().trim().min(1).max(80),
    phone: z.string().trim().max(24).optional(),
    email: z.email().max(254).optional()
  }).refine(c => !!c.phone || !!c.email, 'a phone number or an email'),
  /** The guest agreed to the booking terms shown with the price */
  acceptTerms: z.literal(true),
  /** The version of the terms the page showed (#439, D133); a page from before #439 sends none */
  termsVersion: z.string().max(40).optional(),
  /** What they said to the separate box for offers (#1331, D542), and the words the page showed: never part of what makes a retry the same booking, nor needed to book */
  offers: z.object({ agreed: z.boolean(), words: z.string().max(300) }).optional(),
  /** Departure picked per stop, 'HH:MM', where a stop runs more than once a day */
  times: z.record(z.string().regex(/^[a-z0-9-]{2,80}$/), z.string().regex(/^\d{2}:\d{2}$/)).optional(),
  /** The total the guest was shown, so a changed price is said before payment (TRD Pricing) */
  expectedTotalPesewas: z.number().int().nonnegative().optional(),
  /** Where the guest came from, as the phone kept it (#275, D100): cleaned by `cleanAttribution()`; a bad tag is dropped, never refused.
   * `days`: how long ago the link was first clicked; older than the link window setting, the tags aren't kept (#62, D171) */
  attribution: z.object({ source: z.unknown(), medium: z.unknown(), campaign: z.unknown(), days: z.unknown() }).partial().optional(),
  /** What the guest would like that can't be booked (#175, D354): kept as a note on the booking for the host's staff, never part of what makes a retry the same booking */
  wishes: z.array(z.string().max(220)).max(10).optional(),
  /** Booked from a shared plan (#101, D177): its code; the route checks the organiser and takes the trip from the plan the server keeps.
   * A surprise plan's booking says so because of this link (#134, D180) */
  group: z.string().regex(/^[a-hjkmnp-z2-9]{12}$/).optional()
})
export type SubmitBody = z.infer<typeof submitBody>

export class BookingError extends Error {
  constructor(public statusCode: number, message: string, public data?: Record<string, unknown>) {
    super(message)
  }
}

const JUST_FILLED = 'Part of your day just filled up. Try another time or date.'

class KeyTaken extends Error {}

export interface SubmitResult {
  bookingId: string
  /** False when the idempotency key already had a booking (a retry) */
  created: boolean
  priceChanged: boolean
  /** When an offer code was given (#275, D100): whether it came off, or why not, for the guest */
  promo?: { code: string, applied: boolean, discountPesewas: number, message: string | null } | null
}

/**
 * What a booking keeps of the box for offers (#1331, D542): the guest's own
 * answer, about the number they gave. Nothing when nobody was asked: an
 * assistant's booking, one a signed-in sys-admin makes (the route leaves out
 * anybody else's from a team), no number, a funeral weekend. A yes to other
 * words than the box has now is no yes to these; a no is a no whatever the
 * words. Dated as the request came, so one that was slow is never the later.
 */
async function offersSaid(offers: SubmitBody['offers'], via: string, phone: string | null, theme: string) {
  if (!offers || via !== 'guest' || !phone || isQuiet(theme)) return null
  const at = new Date()
  const shown = offers.words.trim() === OFFERS_AT_BOOKING
  if (offers.agreed && !shown) return null
  return { offersAgreed: offers.agreed, offersAt: at, offersWording: shown ? OFFERS_AT_BOOKING : null, offersVersion: shown ? await privacyVersionNow() : null }
}

/**
 * Booking submit (#35): reprice on the server, then in one transaction create
 * the booking and its lines and, for a booking awaiting payment, lock the
 * slots it needs (`SELECT … FOR UPDATE`, in id order so two submits never
 * deadlock), check free space and place 15-minute holds. A retry with the
 * same idempotency key returns the same booking; the same key with a
 * different trip is refused.
 */
export async function submitBooking(body: SubmitBody | Omit<SubmitBody, 'acceptTerms'>, who: { via: 'guest' | 'admin' | 'agent', userId?: string, agent?: string, group?: { planId: string, memberId: string }, /** Whose page books, for a map company's daily limit (R39): never kept */ address?: string }): Promise<SubmitResult> {
  const phone = body.contact.phone ? normalisePhone(body.contact.phone) : null
  if (body.contact.phone && !phone) throw new BookingError(400, 'That phone number doesn\'t look right. Try it with the country code, like +233 24 000 0000.')

  const { idempotencyKey, expectedTotalPesewas, contact: _c, acceptTerms: _a, termsVersion: shownTerms, attribution, wishes, offers, group: _g, ...trip } = body as SubmitBody
  const offersKept = await offersSaid(offers, who.via, phone, trip.theme)
  // System → Bookings (#657, D270): the hold and the cap per contact, as they are now (the group size comes with the day's host, #674)
  const rules = await rulesNow(BOOKING_RULES)
  const termsVersion = await termsVersionNow()
  // The launch terms now (#659, D272): kept on the booking, so a later change never reaches it
  const launchTerms = launchTermsOf(await rulesNow(LAUNCH_TERMS_RULES))
  // The terms changed since the page opened (a release in between, or a number they quote): agree to the new words first (#439, D133)
  if (shownTerms !== undefined && shownTerms !== termsVersion) throw new BookingError(409, TERMS_CHANGED, { termsChanged: true })
  // An assistant's booking says so when its link carried no tags: source its name, medium agent (#275, D100)
  const settings = (await getCodeSettings()).settings
  // The day it is laid out with, kept so it never moves under the guest (#661, D275; forward only, D267)
  const [plannerDay, nearYou, airportPickup] = await Promise.all([rulesNow(DAY_RULES), rulesNow(ROAD_RULES), rulesNow(PICKUP_RULES)])
  const linkAge = Number.isInteger(attribution?.days) ? Number(attribution!.days) : 0
  const tagged = linkAge < settings.affiliate.linkDays ? cleanAttribution(attribution) : null
  const from = tagged ?? (who.via === 'agent' ? { source: cleanTag(who.agent) ?? 'agent', medium: 'agent', campaign: null } : null)
  const hash = requestHash({ ...trip, contact: { name: body.contact.name, phone, email: body.contact.email?.toLowerCase() ?? null } })

  const db = getAdminDB()
  const existing = await findByKey(idempotencyKey)
  if (existing) return replay(existing, hash, wishes, offersKept)

  // Nights just sold on Airbnb, Booking.com or another channel are seen before this one is (#65, D316)
  if (trip.stops) await freshenFeeds({ slugs: trip.stops.map(s => typeof s === 'string' ? s : s.product) })
  let plan = await planDay(trip, {}, { address: who.address })
  // An occasion's own bundle names no stops: read now, and the locked check below sees it
  if (!trip.stops) await freshenFeeds({ productIds: [...plan.products.values()].map(p => p.id) })
  // A day the host prices (the quote path) has no price for a code to come off: priced without it (#275, D100)
  if (plan.promo?.applied && plan.hostPrices) plan = await planDay({ ...trip, code: undefined }, {}, { address: who.address })
  const { quote } = plan
  const promo = plan.promo?.applied && plan.promo.ok ? { code: plan.promo.code, discountPesewas: quote.discountPesewas, affiliateId: plan.promo.affiliateId ?? null } : null
  // An affiliate's link (#62, D171): the booking is theirs when it came by the link inside the window, with or without money off
  // A booking through a company's link (#585, D256) came from the company, not an affiliate: no commission
  // A trip its tour organiser opened is theirs, whatever link anyone came by (#992, D429): one booking earns once
  const organiserRow = plan.company ? null : await planEarnsFor(who.group?.planId)
  const affiliateId = plan.company ? null : organiserRow ?? promo?.affiliateId ?? (trip.ref && from?.medium === 'partner' && from.source === trip.ref.slug ? await linkedAffiliate(trip.ref, settings) : null)
  // The organiser's reward as it is now, for a shared plan (#1100, D493): kept, so what the plan said when it was booked holds
  const reward = await rewardKept({ group: !!who.group, company: !!plan.company })
  if (!quote.bookable) {
    const blocked = quote.lines.filter(l => ['closed', 'full', 'too_short'].includes(l.availability))
    // Only departures that filled up (#734): the same words as when the last places go while this one books
    if (blocked.every(l => l.availability === 'full' && plan.stops.find(s => s.product === l.product)?.priceBasis !== 'night')) throw new BookingError(409, JUST_FILLED, { full: [...new Set(blocked.map(l => l.product))] })
    throw new BookingError(409, 'Part of your day can\'t be booked on that date.', {
      lines: blocked.map(l => ({ product: l.product, availability: l.availability, minNights: l.minNights }))
    })
  }
  // An airport pick-up books with every arrival's flight and landing time (#540, D262); the partner tracks the flight.
  // On the guest site it must have its arrivals; an assistant's is one car count for the group (the v1 spec has no flights)
  if (who.via !== 'agent') {
    const bare = plan.stops.find(s => (plan.products.get(s.product)?.airportPickup || plan.products.get(s.product)?.airportDropoff) && !plan.arrivals.has(s.product))
    if (bare) throw new BookingError(400, `Add the flight number and when it ${plan.products.get(bare.product)?.airportDropoff ? 'leaves' : 'lands'} for ${bare.label}.`, { arrival: bare.product })
  }
  for (const [slug, list] of plan.arrivals) {
    const gap = list.map(arrivalMissing).find(Boolean)
    if (gap) throw new BookingError(400, `${gap} for ${quote.lines.find(l => l.product === slug)?.label ?? 'the airport car'}.`, { arrival: slug })
  }
  // The drive from Accra as the planner showed it (#1270, D470): kept with the rules, so the booked day never moves
  const madeWith = driveByRoad(plannerDay, plan.stops.map((s) => {
    const p = plan.products.get(s.product)
    return { product: s.product, label: s.label ?? p?.name ?? s.product, kind: (p?.kind ?? null) as StopKind | null, durationMinutes: null, day: s.day ?? 0, out: !!p?.airportDropoff, place: p?.lat != null && p?.lng != null ? { lat: p.lat, lng: p.lng } : null }
  }), nearYou)
  const hosts = new Set([...plan.products.values()].filter(p => quote.lines.some(l => l.product === p.slug)).map(p => p.organizationId))
  if (hosts.size === 0) {
    // A day of stops nobody has published yet can still be asked for (quote path): the host listing them takes it
    const listed = await db.selectDistinct({ org: product.organizationId }).from(product).where(inArray(product.slug, quote.lines.map(l => l.product)))
    for (const r of listed) hosts.add(r.org)
  }
  if (hosts.size === 0) throw new BookingError(409, 'Nothing on this day can be booked yet.')
  if (hosts.size > 1) throw new BookingError(409, 'These stops are sold by different hosts and can\'t be booked together yet.')
  const hostId = [...hosts][0]!

  const status: BookingStatus = startingStatus(quote, plan.theme.bookingMode, plan.quoteAboveGuests)
  const scheduled = new Set([...plan.products.values()].filter(p => p.hasSchedule).map(p => p.slug))
  const needs = status === 'awaiting_payment' ? holdNeeds(quote, plan.stops, scheduled, body.times) : []
  const productIds = new Map([...plan.products.values()].map(p => [p.slug, p.id]))

  for (let attempt = 0; ; attempt++) {
    try {
      const id = await db.transaction(async (tx) => {
        // A booking made from a shared plan is held while the organiser chooses how the group pays (#548, D191)
        const holdMinutes = who.group ? (await getSplitSettings()).chooseMinutes : rules.holdMinutes
        const [{ until }] = (await tx.execute(sql`select now() + make_interval(mins => ${holdMinutes}) as until`)).rows as Array<{ until: Date | string }>
        const holdUntil = new Date(until)
        // A shared plan books once at a time (#101, D177): locked, so two organisers booking at once can't both
        // What it asks its host for is read under the same lock (#868, D377): a wish saved while this is priced goes too
        let asked = wishes
        if (who.group) {
          const [g] = (await tx.execute(sql`select wishes from group_plan where id = ${who.group.planId}::uuid for update`)).rows as Array<{ wishes: Array<{ at: string, text: string }> | null }>
          asked = (g?.wishes ?? []).map(wishLine)
          const [live] = (await tx.execute(sql`select code from booking where group_plan_id = ${who.group.planId}::uuid and status not in ('cancelled', 'refunded', 'expired', 'completed') limit 1`)).rows as Array<{ code: string }>
          if (live) throw new BookingError(409, `The group has booked this plan already (${live.code}). Open the group's page to pay.`, { code: live.code })
        }
        // The code's last uses go one booking at a time: its row is locked while this booking counts and takes one
        let codeTerms: Record<string, unknown> | null = null
        if (promo?.code) {
          const [row] = (await tx.execute(sql`select max_uses, active, kind, founding, owner_booking_id from promo_code where code = ${promo.code} for update`)).rows as Array<{ max_uses: number, active: boolean, kind: string, founding: boolean, owner_booking_id: string | null }>
          if (!row?.active) throw new BookingError(409, `${promoMessage('unknown')} The price is without it now.`, { promo: 'unknown', code: promo.code })
          if (row.kind === 'referral') {
            // A friend's code (D171): not on the owner's own phone or email, and only for a first booking
            const refusal = await referralRefusal(tx, row.owner_booking_id, { phone, email: body.contact.email?.toLowerCase() ?? null })
            if (refusal) throw new BookingError(409, `${refusal} The price is without it now.`, { promo: 'referral', code: promo.code })
            codeTerms = { kind: 'referral', code: promo.code, ownerBookingId: row.owner_booking_id, referrerRewardPesewas: settings.referral.referrerRewardPesewas, referrerCapPerYear: settings.referral.referrerCapPerYear, partRefund: settings.referral.partRefund }
          }
          else if (row.founding) {
            // One invitation, one booking, and the offer's stays counted over every invitation, one booking at a time (#65, D315)
            await lockFounding(tx)
            const f = settings.founding
            if (!f.enabled || await promoUses(tx, promo.code) > 0 || await foundingStays(tx) >= f.maxStays) throw new BookingError(409, `${promoMessage('used_up')}`, { promo: 'used_up', code: promo.code })
            codeTerms = { kind: 'founding', code: promo.code, percentOff: f.percentOff, maxStays: f.maxStays, asks: f.asks }
          }
          else if (await promoUses(tx, promo.code) >= row.max_uses) {
            throw new BookingError(409, 'That code has just been used up. The price is without it now.', { promo: 'used_up', code: promo.code })
          }
        }
        // The affiliate terms the booking was made under, copied like prices (T7, D171): later changes never touch it.
        // A friend's code and an affiliate's link on one booking: the friend's code gives the money off, and the booking stays the affiliate's
        if (affiliateId) {
          const terms = await affiliateTerms(tx, affiliateId, settings)
          codeTerms = codeTerms ? { ...codeTerms, affiliate: terms } : terms
        }
        const [b] = await tx.insert(booking).values({
          organizationId: hostId,
          // Booked through the company's own link (#585, D256): named for the company when its stops are the link's host's
          corporateAccountId: plan.company && plan.company.organizationId === hostId ? plan.company.accountId : null,
          code: bookingCode(randomBytes(6)),
          idempotencyKey,
          requestHash: hash,
          themeId: plan.theme.id,
          themeSlug: plan.theme.slug,
          status,
          onDate: quote.date,
          nights: trip.nights ?? null,
          guests: quote.guests,
          totalPesewas: quote.totalPesewas,
          depositPesewas: quote.depositPesewas,
          balancePesewas: quote.balancePesewas,
          balanceDueDate: quote.balanceDueDate,
          // The occasion's way of paying a split goes with the policy, as it was when booked (T7, #548); with no policy there's no deposit, so all at once
          policy: plan.policy ? { ...plan.policy, splitPays: plan.theme.splitPays } : null,
          rules: { planner_day: madeWith, near_you: nearYou, airport_pickup: airportPickup, ...reward },
          launchTerms,
          holdExpiresAt: status === 'awaiting_payment' ? holdUntil : null,
          contactName: body.contact.name,
          contactPhone: phone,
          contactEmail: body.contact.email?.toLowerCase() ?? null,
          // An agent's human agrees to the terms on the booking page before paying (D85)
          termsAcceptedAt: who.via === 'agent' ? null : new Date(),
          termsVersion: who.via === 'agent' ? null : termsVersion,
          ...offersKept,
          createdVia: who.via,
          agentName: who.via === 'agent' ? who.agent ?? null : null,
          createdBy: who.userId ?? null,
          // An affiliate's money off is kept under a code naming the link, so the discount always has its reason (booking_discount_check)
          promoCode: promo?.code || (promo?.affiliateId && trip.ref ? affiliateCodeOf(trip.ref.slug) : null),
          discountPesewas: promo?.discountPesewas ?? 0,
          affiliateId: affiliateId ?? null,
          codeTerms,
          // The taxes in this price and the settings they came from (#549, D215)
          taxTerms: plan.taxSettings as unknown as Record<string, unknown>,
          taxBreakdown: plan.taxes as unknown as Record<string, unknown>,
          source: from?.source ?? null,
          medium: affiliateId && !organiserRow ? 'affiliate' : from?.medium ?? null,
          campaign: from?.campaign ?? null,
          groupPlanId: who.group?.planId ?? null
        }).onConflictDoNothing({ target: booking.idempotencyKey }).returning({ id: booking.id })
        // Another request with this key got there first (a double tap): it wins
        if (!b) throw new KeyTaken()
        // Staff read it in the booking's history; with no author it is the guest's own (D354)
        const wished = wishesNote(asked)
        if (wished) await tx.insert(bookingNote).values({ organizationId: hostId, bookingId: b.id, body: wished })
        // Payer 1 is the organiser (#104); their contact stays on the booking. Split payment adds more (#98)
        await tx.insert(bookingPayer).values({ organizationId: hostId, bookingId: b.id, number: 1, isOrganiser: true, groupMemberId: who.group?.memberId ?? null })

        const lines = await tx.insert(bookingLine).values(quote.lines.map((l, i) => {
          const p = plan.products.get(l.product)
          const stop = plan.stops.find(s => s.product === l.product)
          const a = l.arrival != null ? plan.arrivals.get(l.product)?.[l.arrival] : undefined
          return {
            organizationId: hostId,
            bookingId: b.id,
            productId: p?.id ?? null,
            supplierOrganizationId: p?.supplierOrganizationId ?? null,
            productSlug: l.product,
            label: l.label,
            priceBasis: stop?.priceBasis ?? null,
            bookingMode: (stop?.bookingMode ?? 'on_request') as 'instant' | 'on_request' | 'quote',
            sortOrder: i,
            day: l.day,
            onDate: l.date,
            // For part of the group (#207): kept, so a move or a weather change prices and counts the same few (#829, D363)
            guests: !a && stop?.guests && stop.guests < quote.guests ? stop.guests : null,
            // A pick-up starts when its flight lands (#540), a drop-off when its car leaves (#644)
            startTime: a?.carAt ?? a?.at ?? '',
            arrival: a ? { flight: a.flight, at: a.at, people: a.people, childSeats: a.childSeats, bags: a.bags, ...(a.out ? { out: true as const } : {}), ...(a.nextDay ? { nextDay: true as const } : {}), ...(a.share ? { share: true as const } : {}), ...(l.ride ? { ride: l.ride } : {}) } : null,
            // Where a ride goes and the road it was priced by (#1121, D531)
            trip: plan.trips.get(l.product) ?? null,
            units: l.units,
            unitLabel: l.unitLabel || null,
            unitPricePesewas: l.unitPricePesewas,
            amountPesewas: l.amountPesewas,
            // The nights by rate, copied like the price (#209, T7)
            nightRates: l.nightRates ?? null,
            // In another flight's cars (#737): the partner is asked once, on that flight's line
            status: l.units === 0 && l.ride && lineStatus(l, stop?.bookingMode ?? 'on_request') === 'requested' ? 'held' : lineStatus(l, stop?.bookingMode ?? 'on_request'),
            asked: lineStatus(l, stop?.bookingMode ?? 'on_request') === 'requested',
            // The product's own cancellation terms, copied like the policy (D75, D84): later edits never change them
            refundTiers: p?.ownTerms ?? null,
            // What the partner is paid and keeps on a cancellation, copied like the price (T7, #46, D124)
            unitNetPesewas: p?.unitNetPesewas ?? null,
            netPesewas: p?.netPesewas ?? null,
            partnerTerms: p?.partnerTerms ?? null
          }
        })).returning({ id: bookingLine.id, sortOrder: bookingLine.sortOrder, status: bookingLine.status })

        if (needs.length) {
          // One contact can't keep more than `holdsPerContact` bookings waiting to be paid on one product (#496, D230);
          // guests and agents only: a signed-in sys-admin booking for people on the phone isn't the loop this stops
          const over = who.via === 'admin' ? [] : await contactsOverHoldCap(tx, needs, { phone, email: body.contact.email?.toLowerCase() ?? null }, rules.holdsPerContact)
          if (over.length) {
            const labels = over.map(p => quote.lines.find(l => l.product === p)?.label ?? p)
            throw new BookingError(409, `You already have ${rules.holdsPerContact} ${rules.holdsPerContact === 1 ? 'booking' : 'bookings'} waiting to be paid for ${labels.join(' and ')}. Pay for one, or wait for its hold to run out, then book again.`, { heldCap: over })
          }
          const locked = await lockSlots(tx, plan, needs, productIds)
          const fit = allocate(needs, productIds, locked.slots, locked.space)
          if (!fit.ok) throw new BookingError(409, JUST_FILLED, { full: fit.full })
          const lineId = new Map(lines.map(l => [l.sortOrder, l.id]))
          await tx.insert(hold).values(fit.holds.map(h => ({
            organizationId: hostId,
            bookingId: b.id,
            bookingLineId: lineId.get(h.line)!,
            slotId: h.slotId,
            quantity: h.quantity,
            expiresAt: holdUntil
          })))
          for (const h of fit.holds) {
            await tx.update(slot).set({ held: sql`${slot.held} + ${h.quantity}` }).where(eq(slot.id, h.slotId))
          }
          // The departure each line got
          for (const h of fit.holds) {
            // A pick-up keeps its landing time (#540)
            if (h.startTime && quote.lines[h.line]?.arrival == null) await tx.update(bookingLine).set({ startTime: h.startTime }).where(eq(bookingLine.id, lineId.get(h.line)!))
          }
          // Past the partner's daily instant allotment, the line is asked instead (D8, D80). Counted under the slot locks above
          for (const need of needs) {
            const line = lines.find(l => l.sortOrder === need.line)
            const p = plan.products.get(need.product)
            if (!line || line.status !== 'held' || !p) continue
            const sold = p.dailyInstantAllotment > 0 && p.priceBasis !== 'night' ? await soldInstant(tx, p.id, need.dates[0]!, b.id) : 0
            if (!staysInstant({ allotment: p.dailyInstantAllotment, soldInstantToday: sold, quantity: need.quantity, priceBasis: p.priceBasis })) {
              await tx.update(bookingLine).set({ status: 'requested', asked: true }).where(eq(bookingLine.id, line.id))
            }
          }
        }
        return b.id
      })
      const [row] = await db.select({ code: booking.code }).from(booking).where(eq(booking.id, id)).limit(1)
      await trace({ action: 'booking.submitted', userId: who.userId, subject: { type: 'booking', id: row!.code }, facts: { status, totalPesewas: quote.totalPesewas, via: who.via, ...(promo ? { promoCode: promo.code || undefined, discountPesewas: promo.discountPesewas } : {}), ...(affiliateId ? { affiliate: true } : {}), ...(from ?? {}) } })
      return {
        bookingId: id,
        created: true,
        priceChanged: expectedTotalPesewas != null && expectedTotalPesewas !== quote.totalPesewas,
        promo: trip.code ? { code: plan.promo?.code ?? '', applied: !!promo, discountPesewas: promo?.discountPesewas ?? 0, message: promo ? null : plan.promo?.message ?? 'That code doesn\'t apply to a day the host prices; it can\'t come off a quote.' } : null
      }
    }
    catch (err) {
      if (err instanceof KeyTaken) {
        const row = await findByKey(idempotencyKey)
        if (row) return replay(row, hash, wishes, offersKept)
      }
      // A code already in use: draw another (about 1 in a billion per booking)
      if (attempt < 3 && (err as { code?: string, constraint?: string }).code === '23505' && String((err as { constraint?: string }).constraint).includes('code')) continue
      throw err
    }
  }
}

async function findByKey(key: string) {
  const [row] = await getAdminDB().select({ id: booking.id, organizationId: booking.organizationId, requestHash: booking.requestHash }).from(booking).where(eq(booking.idempotencyKey, key)).limit(1)
  return row
}

async function replay(row: { id: string, organizationId: string, requestHash: string }, hash: string, wishes?: string[], offers?: Awaited<ReturnType<typeof offersSaid>>): Promise<SubmitResult> {
  if (row.requestHash !== hash) throw new BookingError(409, 'That booking was already sent with different details. Start a new booking to change it.')
  // Something they thought of since (a cot, #865): one more note, so the host has what they last asked for
  const wished = wishesNote(wishes)
  if (wished) {
    const db = getAdminDB()
    const [last] = await db.select({ body: bookingNote.body }).from(bookingNote).where(and(eq(bookingNote.bookingId, row.id), isNull(bookingNote.authorId))).orderBy(desc(bookingNote.createdAt)).limit(1)
    if (last?.body !== wished) await db.insert(bookingNote).values({ organizationId: row.organizationId, bookingId: row.id, body: wished })
  }
  // The box for offers ticked or cleared since they first sent it (#1331): what they last said stands. Said again, it is
  // said now: a list they joined in between doesn't undo it. A slow first try that lands after the second changes nothing
  if (offers) await getAdminDB().update(booking).set(offers).where(and(eq(booking.id, row.id), isNull(booking.forgottenAt), sql`(${booking.offersAt} is null or ${booking.offersAt} < ${offers.offersAt.toISOString()}::timestamptz)`))
  return { bookingId: row.id, created: false, priceChanged: false }
}

/** Places already sold without asking for a product on a date: live holds and booked places on lines nobody asked (D8) */
async function soldInstant(tx: Tx, productId: string, onDate: string, exceptBooking: string): Promise<number> {
  const [{ n }] = (await tx.execute(sql`
    select coalesce(sum(h.quantity), 0)::int as n
    from hold h join booking_line l on l.id = h.booking_line_id
    where l.product_id = ${productId}::uuid and l.on_date = ${onDate}::date and l.asked = false
      and h.booking_id <> ${exceptBooking}::uuid
      and ((h.status = 'active' and h.expires_at > now()) or h.status = 'converted')
  `)).rows as Array<{ n: number }>
  return Number(n)
}

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/**
 * The products in `needs` on which this contact (its phone or its email)
 * already has `cap` bookings holding places (System → Bookings), waiting to be
 * paid (#496, D230). Takes a transaction lock per contact first, so two
 * submits for the same person on different slots can't both slip under the
 * cap; the locks go in sorted order so two submits never deadlock.
 */
async function contactsOverHoldCap(tx: Tx, needs: ReturnType<typeof holdNeeds>, contact: { phone: string | null, email: string | null }, cap: number): Promise<string[]> {
  const keys = [contact.phone, contact.email].filter((k): k is string => !!k).sort()
  if (!keys.length) return []
  for (const k of keys) await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`hold-cap:${k}`}, 0))`)
  const products = [...new Set(needs.map(n => n.product))]
  const rows = (await tx.execute(sql`
    select l.product_slug as product, count(distinct b.id)::int as n
    from hold h join booking b on b.id = h.booking_id join booking_line l on l.id = h.booking_line_id
    where h.status = 'active' and h.expires_at > now() and b.status = 'awaiting_payment'
      and l.product_slug in (${sql.join(products.map(p => sql`${p}`), sql`, `)})
      and (${contact.phone ? sql`b.contact_phone = ${contact.phone}` : sql`false`} or ${contact.email ? sql`b.contact_email = ${contact.email}` : sql`false`})
    group by l.product_slug`)).rows as Array<{ product: string, n: number }>
  return overHoldCap(needs, Object.fromEntries(rows.map(r => [r.product, r.n])), cap)
}

/**
 * Makes sure each slot the needs touch exists (slots are made `slotDays`
 * ahead nightly; a later date or a missed run makes them here from the same rules),
 * then locks every candidate row in id order, after the space each stay's
 * night shares (#274), and reads its live held count and what's taken on its nights.
 */
async function lockSlots(tx: Tx, plan: PlannedDay, needs: ReturnType<typeof holdNeeds>, productIds: Map<string, string>): Promise<{ slots: LockedSlot[], space: StaySpace }> {
  for (const need of needs) {
    const stop = plan.stops.find(s => s.product === need.product)!
    const productId = productIds.get(need.product)!
    const orgId = plan.products.get(need.product)!.organizationId
    for (const d of need.dates) {
      const made = slotsFor(stop.rules, stop.exceptions, d, 1)
      if (made.length) {
        await tx.insert(slot).values(made.map(m => ({ organizationId: orgId, productId, ...m })))
          .onConflictDoNothing({ target: [slot.productId, slot.onDate, slot.startTime] })
      }
    }
  }
  const pids = [...new Set(needs.map(n => productIds.get(n.product)!))]
  const dates = [...new Set(needs.flatMap(n => n.dates))]
  const candidates = await tx.select({ id: slot.id }).from(slot)
    .where(sql`${inArray(slot.productId, pids)} and ${inArray(slot.onDate, dates)}`)
    .orderBy(asc(slot.id))
  if (!candidates.length) return { slots: [], space: emptySpace() }
  const ids = candidates.map(c => c.id)
  // Locked in id order: every submit takes locks in the same order, so none waits on another in a circle
  await lockSlotsAndKin(tx, ids)
  const sorted = [...dates].sort()
  const space = await readStaySpace(tx, pids, sorted[0]!, sorted.at(-1)!)
  const slots = await readSlots(tx, { ids })
  return { slots, space }
}
