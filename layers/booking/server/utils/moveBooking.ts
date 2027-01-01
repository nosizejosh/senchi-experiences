import { refreshBookingTaxes } from './bookingTaxes'
import { arrivalWords } from '../../../catalogue/shared/utils/pickup'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { booking, bookingLine, bookingPayer, hold, payment, paymentRefund, payoutItem, paymentSplit, slot, weatherChange } from '~~/server/database/schema'
import type { BookingStatus } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { planDay, type PlannedDay } from '../../../catalogue/server/utils/planQuote'
import type { Ride } from '../../../catalogue/shared/utils/pickup'
import { PICKUP_RULES, type BookingRuleSnapshot } from '../../../catalogue/shared/utils/plannerRules'
import { rulesAsMade } from '../../../shared/shared/utils/ruleSettings'
import { addDaysIso, isIsoDate, minNightsOn, type QuoteLine } from '../../../catalogue/shared/utils/quote'
import { nightGroups } from '../../../catalogue/shared/utils/stayRates'
import { slotsFor } from '../../../catalogue/shared/utils/slots'
import { allocate, holdNeeds, type HoldNeed } from '../../shared/utils/holds'
import { lockSlotsAndKin, readSlots, readStaySpace } from './staySpace'
import { freshenFeeds } from './channelSync'
import { bookingMoney, takeOffPrice, tripMoney, tripTotal } from '../../shared/utils/payments'
import { lockOrders, ordersPreview, planOrders, saveOrders, settleOrders, type OrdersMove, type StopPlaces } from './moveOrders'
import { groupShares } from '../../shared/utils/groupShares'
import { leftFor } from './owed'
import { changesOwedBack, changesUnsent, owedBackPesewas } from './changesOwedBack'
import { cantMove, moveMoney, netAfterMove, staffPriced } from '../../shared/utils/move'
import { daysBetween, lineNetPesewas } from '../../shared/utils/payouts'
import { rewardAfter } from '../../../organisers/server/utils/organiserReward'
import { rewardChangeKey } from '../../../organisers/shared/utils/organiserReward'
import { BookingError } from './submitBooking'
import { groupLooksAgain } from './weatherPlans'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { HOST_BOOKING_RULES } from '../../shared/utils/hostBookingRules'
import { sharesAfterMove } from '../../shared/utils/split'
import { getSplitSettings } from './splitSettings'
import { aheadWords, BOOKING_RULES, earliestBookable, earliestWords, latestBookable } from '../../shared/utils/bookingRules'

export const moveBody = z.object({
  /** The new first day, YYYY-MM-DD */
  date: z.string().refine(isIsoDate, 'date must be YYYY-MM-DD'),
  /** Keep today's prices instead of the catalogue's for the new day */
  keepPrice: z.boolean().optional(),
  /** Why the day changes, kept in the history (3 to 200 characters) */
  reason: z.string().trim().min(3).max(200),
  /** Staff have agreed the new day with every partner on the booking (needed when a booked day has partner stops) */
  partnersAgreed: z.boolean().optional(),
  /** The in-stay orders the box said will be cancelled and refunded (#793, D366), by id: any others, and nothing moves */
  ordersOff: z.array(z.string().uuid()).max(200).optional(),
  /** The shares the box said will change (#965, D393), payer number to pesewas more or less: anything else, and nothing moves */
  shares: z.record(z.string().regex(/^\d{1,3}$/), z.number().int()).optional(),
  /** What the box said the new day does to the organiser's reward, ticked by staff (#1334): without it, or if it has changed, nothing moves */
  reward: z.string().max(40).optional()
})
export type MoveBody = z.infer<typeof moveBody>

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

type Movable = Pick<typeof booking.$inferSelect, 'id' | 'status' | 'onCreditAt' | 'split'>
/** Why this booking's day can't change, whatever the new day; null when it can. `planMove()` refuses with it, and nobody is offered another day it would refuse (#1113) */
export async function moveRefusal(b: Movable): Promise<string | null> {
  const why = cantMove(b.status)
  if (why) return why
  // A booking on credit (#583, D254): its total, due day and invoice were agreed with the company
  if (b.onCreditAt) return 'This booking is on credit with its company, so its day can\'t change here. Cancel it and book the new day, or ask 82Brands.'
  // A quote whose group is paying it in shares (#534, D222): its day and price stay as split
  if (b.split && b.status === 'quoted') return 'The group is paying this quote in shares, so its day can\'t change until it\'s paid. Cancel it to start again.'
  const db = getAdminDB()
  const lines = (await db.select({ id: bookingLine.id, status: bookingLine.status }).from(bookingLine).where(eq(bookingLine.bookingId, b.id))).filter(l => l.status !== 'cancelled').map(l => l.id)
  const paidOut = lines.length ? await db.select({ id: payoutItem.id }).from(payoutItem).where(inArray(payoutItem.bookingLineId, lines)).limit(1) : []
  // Or its share went to a partner at checkout, or may have (#67): the new day's terms could give the guest back what the partner has
  const atCheckout = lines.length ? await db.select({ id: paymentSplit.id }).from(paymentSplit).where(and(inArray(paymentSplit.bookingLineId, lines), inArray(paymentSplit.status, ['pending', 'settled', 'unclear']))).limit(1) : []
  if (paidOut.length || atCheckout.length) return 'A partner has already been paid for part of this booking, so its day can\'t change.'
  // A weather change waiting for answers or payment (#590, D261) holds places for the old days: it ends first
  const changing = await db.select({ id: weatherChange.id }).from(weatherChange).where(and(eq(weatherChange.bookingId, b.id), inArray(weatherChange.status, ['asked', 'held']))).limit(1)
  return changing.length ? 'A weather change is waiting on this booking. Record the partners\' answers, or let it run out, before changing the date.' : null
}

/**
 * What moving a booking to `date` would do (#377, D145), without changing
 * anything: the new total from the server (the catalogue's price for the
 * stops on the new day, D35, unless the price is kept), what's paid, what's
 * left and by when. `moveBooking()` runs the same and then saves it.
 */
export async function planMove(organizationId: string, code: string, input: { date: string, keepPrice?: boolean }) {
  const db = getAdminDB()
  const [b] = await db.select().from(booking).where(and(eq(booking.code, code), eq(booking.organizationId, organizationId))).limit(1)
  if (!b) throw new BookingError(404, 'Booking not found')
  const why = await moveRefusal(b)
  if (why) throw new BookingError(409, why)
  const today = new Date().toISOString().slice(0, 10)
  if (input.date === b.onDate) throw new BookingError(400, 'That is already the booking\'s day.')
  if (input.date < today) throw new BookingError(400, 'The new day has passed.')
  const ahead = await rulesNow(BOOKING_RULES)
  if (input.date > latestBookable(ahead)) throw new BookingError(400, `Bookings open up to ${aheadWords(ahead.horizonDays)} ahead.`)
  if (input.date < earliestBookable(ahead)) throw new BookingError(400, `Bookings start from ${earliestWords(ahead)}.`) // #858, D350

  const all = (await db.select().from(bookingLine).where(eq(bookingLine.bookingId, b.id))).filter(l => l.status !== 'cancelled').sort(inOrder)
  // The trip's own stops; what the guest ordered in the flat moves by its own rules (D310)
  const lines = all.filter(l => !l.stayOrderId)

  const booked = b.status !== 'requested' && b.status !== 'quoted'
  const keepPrice = staffPriced(b) || !!input.keepPrice
  // A booked day is planned again on the new date: its catalogue price, and its stops' schedules for the places
  let plan: PlannedDay | null = null
  let planned = new Map<string, PlannedLine>()
  if (booked) {
    await freshenFeeds({ slugs: lines.map(l => l.productSlug) })
    plan = await planDay({ theme: b.themeSlug, date: input.date, guests: b.guests, nights: b.nights ?? undefined, stops: stopsOfLines(lines, b.guests) }, { bookingId: b.id }, { bookedCars: carsOfLines(lines), rides: ridesOfLines(lines), trips: tripsOfLines(lines), bagsPerCar: rulesAsMade(PICKUP_RULES, (b.rules as BookingRuleSnapshot | null)?.airport_pickup).bagsPerCar })
    planned = await planLines(b, lines, plan)
    // The quote knows a departure's places too (#734), but this booking may hold none on it (a quoted stop): movePlaces() decides that
    // So too for a stay whose price is kept: the quote counts the rooms needed now, but it moves with those it was sold with (#809, D348)
    const counts = countChanges(lines, planned)
    const { quote, stops } = plan
    // The quote says `full` before it looks at the fewest nights, which hold whatever the price
    const longEnough = (l: { product: string, date: string, day: number }) => {
      const stop = stops.find(s => s.product === l.product)
      return !stop || quote.nights - l.day >= minNightsOn(stop, l.date).nights
    }
    const shut = quote.lines
      .filter(l => l.availability === 'closed' || l.availability === 'too_short' || (l.availability === 'full' && l.kind === 'stay_night' && !(keepPrice && counts.some(c => c.key === lineKey(l.product, l.arrival)) && longEnough(l))))
      .map(l => l.availability === 'full' ? needsNow(l.label, counts.find(c => c.key === lineKey(l.product, l.arrival))) : l.label)
    if (shut.length) throw new BookingError(409, `Not open on the new day: ${shut.join(', ')}.`, { shut })
  }
  const [payments, refunds] = await Promise.all([
    db.select().from(payment).where(eq(payment.bookingId, b.id)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id))
  ])
  // The trip's own money: orders were paid by themselves, at the price they keep (#793, D310)
  // …less what a weather change still owes back: it is no longer theirs to have paid (#999)
  const netPaid = Math.max(0, tripPaid(payments, refunds) - await changesStillOwed(db, b.id))
  // …and as checkout counts it, so the box and the page say what the guest will be asked for (#918, D391)
  const countsPesewas = (await leftFor(db, b)).towardPesewas - b.inStayPesewas
  const orders = await planOrders(b, lines, input.date, plan ? await stopPlaces(b, lines, plan, keepPrice) : [])
  const inStay = b.inStayPesewas - orders.off.reduce((n, i) => n + i.amountPesewas, 0)
  const money = (countsPesewas: number) => moveMoney({
    status: b.status as BookingStatus,
    totalPesewas: tripTotal(b),
    discountPesewas: b.discountPesewas ?? 0,
    newEnginePesewas: plan ? lines.reduce<number | null>((n, l) => { const p = planned.get(l.id)?.amountPesewas; return n == null || p == null ? null : n + p }, 0) : null,
    keepPrice,
    netPaidPesewas: netPaid,
    countsPesewas,
    policy: b.policy ? { depositPercent: b.policy.depositPercent, balanceDaysBefore: b.policy.balanceDaysBefore } : null,
    newDate: input.date,
    today,
    quoteValidUntil: b.quoteValidUntil
  })
  let result = money(countsPesewas)
  // Cheaper: what was refunded for it comes off the price, so it no longer counts as paid (#1062, D395)
  const off = result.ok ? cheaperBy(b, result.totalPesewas, payments, refunds) : []
  const priceOff = off.reduce((n, r) => n + r.tookPesewas, 0)
  if (priceOff) result = money(countsPesewas - priceOff)
  if (!result.ok) throw new BookingError(409, result.reason)
  // A group paying in shares (#965, D393): the shares follow the new total, by the host's rule of the day it is moved
  const sharesBy: SharesBy | null = b.split && booked ? { by: (await rulesNow(HOST_BOOKING_RULES, b.organizationId)).groupMoves, min: (await getSplitSettings()).minSharePesewas } : null
  const shares = sharesBy && result.totalPesewas != null ? await movedShares(db, b.id, result.totalPesewas, sharesBy, payments, refunds, off) : null
  // The organiser's place, given or promised (#1334, D493): staff are told when the new day has no room for it. A kept price keeps what everyone is paid too
  const rewardNow = keepPrice || !plan || result.totalPesewas == null
    ? null
    : await rewardAfter(db, b, {
        lines: new Map(lines.flatMap((l) => {
          const p = planned.get(l.id)
          return p ? [[l.id, { units: p.units, amountPesewas: p.amountPesewas, ...p.pay }] as const] : []
        })),
        totalPesewas: result.totalPesewas,
        priceOffPesewas: priceOff,
        organiserChangePesewas: shares?.parts.find(c => c.number === 1)?.changePesewas
      })
  const withPartner = (id: string | null) => !!id && id !== b.organizationId
  const partners = lines.some(l => withPartner(l.supplierOrganizationId)) || [...orders.going.map(g => g.item), ...orders.off].some(i => withPartner(i.supplierOrganizationId))
  return {
    booking: b,
    lines,
    plan,
    planned,
    orders,
    sharesBy,
    inStay,
    tripPaidPesewas: netPaid,
    keepPrice,
    preview: {
      from: b.onDate,
      to: input.date,
      totalBeforePesewas: b.totalPesewas,
      ...result,
      totalPesewas: result.totalPesewas == null ? null : result.totalPesewas + inStay,
      changePesewas: result.totalPesewas == null ? 0 : result.totalPesewas + inStay - (b.totalPesewas ?? 0),
      paidPesewas: netPaid + inStay,
      leftPesewas: result.totalPesewas == null ? null : Math.max(0, result.totalPesewas - countsPesewas + priceOff),
      /** Refunded by hand for a cheaper day, and coming off the price now (#1062, D395) */
      priceOffPesewas: priceOff,
      /** Prices stay: staff priced this booking (a quote), or chose to keep them */
      priceKept: keepPrice,
      /** Staff must confirm the partners agreed the new day */
      needsPartners: booked && partners,
      stops: lines.map(l => ({ label: l.label, from: l.onDate, to: addDaysIso(input.date, l.day) })),
      /** What the guest ordered in the flat (#793, D366): what moves with the stay, and what is cancelled and refunded */
      orders: ordersPreview(orders),
      /** Stops that now need another number of cars, groups or rooms (#809, D348): booked and priced with the new day's, or left as sold when the price is kept */
      counts: countChanges(lines, planned).map(({ label, from, to }) => ({ label, from, to })),
      /** Paid in shares (#965, D393): whose share changes, and by how much. First names, for staff */
      shares: (shares?.parts ?? []).map(p => ({ number: p.number, name: p.number === 1 ? b.contactName.split(' ')[0] || 'The organiser' : shares!.payers.find(x => x.number === p.number)?.name?.split(' ')[0] || `Payer ${p.number}`, organiser: p.number === 1, changePesewas: p.changePesewas })),
      /** The organiser's place, given or promised, has no room on the new day (#1334): what staff tick is `key` */
      reward: rewardNow ? { ...rewardNow, key: rewardChangeKey(rewardNow) } : null,
      /** Partners paid more or less on the new day (#835, D364), for staff to agree with them */
      partnerPay: keepPrice ? [] : lines.flatMap((l) => {
        const p = planned.get(l.id)
        const from = lineNetPesewas(l)
        const to = p ? lineNetPesewas({ ...l, units: p.units, ...p.pay }) : from
        return from != null && to != null && from !== to ? [{ label: l.label, fromPesewas: from, toPesewas: to }] : []
      }),
      /** Flights on it (#540, #644): they keep their number and time, so staff check each is right for the new day */
      flights: lines.filter(l => l.arrival).map(l => arrivalWords(l.arrival!))
    }
  }
}

/**
 * Moves a booking to another day (#377, D145), under a lock on the booking:
 * every stop keeps its day of the trip; prices follow `planMove()`; a booked
 * day's places move from the old slots to the new ones in one go, as many as
 * the new day is priced for (#809, D348), or the move is refused and nothing
 * changes; the booking keeps its terms snapshot, and its balance date follows the new day. Money already paid
 * stays; nothing is charged or refunded here. Audited as
 * `booking.date_changed` with the reason.
 */
export async function moveBooking(organizationId: string, code: string, input: MoveBody, by: { /** None: the site's own rule moved it (a hunt short of players, D517) */ userId?: string, /** Owner or admin with two-step sign-in: refunds go at once (D312) */ mayRefund: boolean }, now = new Date()) {
  const { booking: b0, lines: lines0, plan, planned, orders, sharesBy, inStay, tripPaidPesewas, preview } = await planMove(organizationId, code, input)
  if (preview.needsPartners && !input.partnersAgreed) throw new BookingError(400, 'Agree the new day with every partner on the booking first, then tick that you have.', { needsPartners: true })
  // Money goes back only for what the box said would
  if ([...input.ordersOff ?? []].sort().join() !== orders.off.map(i => i.id).sort().join()) throw new BookingError(409, 'What happens to the guest\'s orders changed since you looked. Look at the box again, then move it.', { orders: true })
  // What the plan promised, or what is owed, changes only on a person's word for exactly that (#1334)
  if ((preview.reward?.key ?? '') !== (input.reward ?? '')) throw new BookingError(409, 'The new day has no room for the organiser\'s reward, or it has room again. Look at the box again, then move it.', { reward: true })
  const delta = daysBetween(b0.onDate, input.date)
  const db = getAdminDB()
  const shareParts = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from booking where id = ${b0.id}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, b0.id)).limit(1)
    // Anything that changed since the plan (a payment, a partner, another move) means planning again
    if (b!.status !== b0.status || b!.onDate !== b0.onDate || b!.totalPesewas !== b0.totalPesewas) throw new BookingError(409, 'The booking changed while you were moving it. Open it again and retry.')
    // Split while staff were moving it (#534, D222): checked again under the lock
    if (b!.split && b!.status === 'quoted') throw new BookingError(409, 'The group is paying this quote in shares, so its day can\'t change until it\'s paid. Cancel it to start again.')
    // A payment or refund that landed since the preview changes what's paid: plan again rather than save stale money
    const [pays, refs] = await Promise.all([
      tx.select().from(payment).where(eq(payment.bookingId, b!.id)),
      tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b!.id))
    ])
    if (Math.max(0, tripPaid(pays, refs) - await changesStillOwed(tx, b!.id)) !== tripPaidPesewas || b!.inStayPesewas !== b0.inStayPesewas) throw new BookingError(409, 'A payment or refund came in while you were moving it. Open it again and retry.')
    const lines = (await tx.select().from(bookingLine).where(eq(bookingLine.bookingId, b!.id))).filter(l => l.status !== 'cancelled' && !l.stayOrderId)
    // Its stops too: a weather change that cost nothing leaves the total as it was
    const stopsNow = (list: LineRow[]) => list.map(l => `${l.id} ${l.day} ${l.units}`).sort().join()
    if (stopsNow(lines) !== stopsNow(lines0)) throw new BookingError(409, 'The booking changed while you were moving it. Open it again and retry.')
    await lockOrders(tx, b!.id, orders)
    if (plan) await movePlaces(tx, b!.id, lines, plan, planned, orders, delta, { priceKept: preview.priceKept, staffPriced: staffPriced(b!) })
    for (const l of lines) {
      const p = preview.priceKept ? undefined : planned.get(l.id)
      await tx.update(bookingLine).set({
        onDate: addDaysIso(input.date, l.day),
        // A weather move asked for the old day ends with it (D181): the forecast is looked at again for the new day
        moveTo: null, moveAskedAt: null, moveNotifiedAt: null, moveAnswer: null, moveAnsweredAt: null, weather: null, weatherTold: null, weatherKeptAt: null,
        ...(p ? { units: p.units, unitLabel: p.unitLabel || null, unitPricePesewas: p.unitPricePesewas, amountPesewas: p.amountPesewas, nightRates: p.nightRates ?? null, ...p.pay } : {})
      }).where(eq(bookingLine.id, l.id))
    }
    // In the same save (#965), from the shares as they are now: someone may have covered another's, or dropped out
    const off = cheaperBy(b!, preview.totalPesewas == null ? null : preview.totalPesewas - inStay, pays, refs)
    for (const r of off) await tx.update(paymentRefund).set({ priceOffPesewas: r.priceOffPesewas }).where(eq(paymentRefund.id, r.id))
    const shares = sharesBy && preview.totalPesewas != null ? await movedShares(tx, b!.id, preview.totalPesewas - inStay, sharesBy, pays, refs, off) : null
    // Nobody is asked for what staff didn't read: the rule, a covered share or the price may have changed since
    const said = (list: Array<[string, number]>) => list.map(([n, p]) => `${n}:${p}`).sort().join()
    if (said(Object.entries(input.shares ?? {})) !== said((shares?.parts ?? []).map(p => [String(p.number), p.changePesewas]))) throw new BookingError(409, 'Who in the group pays what changed since you looked. Look at the box again, then move it.', { shares: true })
    for (const c of shares?.changes ?? []) await tx.update(bookingPayer).set({ sharePesewas: c.sharePesewas }).where(eq(bookingPayer.id, c.id))
    await saveOrders(tx, orders, now)
    await tx.update(booking).set({
      onDate: input.date,
      status: preview.status,
      totalPesewas: preview.totalPesewas,
      inStayPesewas: inStay,
      depositPesewas: preview.depositPesewas,
      balancePesewas: preview.balancePesewas,
      balanceDueDate: preview.balanceDueDate,
      quoteValidUntil: preview.quoteValidUntil,
      // So the plan says why the place it promised won't be free (#1334)
      ...(preview.reward?.kind === 'lost' ? { rules: sql`jsonb_set(${booking.rules}, '{organiser_reward,dayChanged}', '1')` } : {})
    }).where(eq(booking.id, b!.id))
    // New prices on the new date: the taxes in them, under the booking's own terms (#549, D215)
    await refreshBookingTaxes(tx, b!.id)
    // A group's open pages look again: their plan lists the booking's day (#753)
    await groupLooksAgain(tx, b!.id)
    return shares?.parts ?? []
  })
  await trace({
    action: 'booking.date_changed',
    userId: by.userId,
    subject: { type: 'booking', id: code },
    facts: { from: b0.onDate, to: input.date, reason: input.reason, totalFromPesewas: b0.totalPesewas, totalToPesewas: preview.totalPesewas, priceKept: preview.priceKept, ...(preview.priceOffPesewas ? { priceOffPesewas: preview.priceOffPesewas } : {}), ...(preview.reward ? { reward: 'no_longer_fits', ...(preview.reward.kind === 'short' && preview.reward.shortPesewas ? { belowOwedPesewas: preview.reward.shortPesewas } : {}) } : {}), ...(shareParts.length ? { payers: shareParts.length } : {}), ...(orders.going.length ? { items: orders.going.length } : {}), ...(orders.off.length ? { refunds: orders.off.length } : {}), ...(preview.status !== b0.status ? { status: preview.status } : {}) },
    // What the guest had ordered for the stay, by name: what came along and what went back
    words: { about: [...orders.going.map(g => `${g.item.label} moved`), ...orders.off.map(i => `${i.label} off`)].join(', ') }
  })
  const refunds = await settleOrders(orders, { organizationId, code, ...by }, now)
  return { ...preview, result: 'moved' as const, /** What came off the guest's orders: none, sent, owed (an owner or admin sends it from Today) or unclear (82Brands checks) */ refunds }
}

/**
 * Moves a booked day's places (#377, D145): each line's converted holds are
 * released from the old slots and booked on the slots `delta` days later. As
 * many as the new day's quote counts, since that is what is priced (a car may
 * take fewer people than when it was booked, #809, D348); a kept price keeps
 * the number it was sold with. Slots are made from the stops' schedules if
 * missing and locked in id order, like submit. If any stop doesn't fit,
 * nothing moves.
 *
 * A departure keeps its time, and the move is refused where the new day
 * doesn't run it. A stay's night is taken on the slot that night has, whatever
 * its check-in time is now. A stop that held nothing because its product had
 * no schedule when it was booked takes places like a new booking's, now that
 * it has one; but a departure on a booking staff priced holds none, as when it
 * was paid: the host arranged it (#836, D365).
 */
async function movePlaces(tx: Tx, bookingId: string, lines: LineRow[], plan: PlannedDay, planned: Map<string, PlannedLine>, orders: OrdersMove, delta: number, how: { priceKept: boolean, staffPriced: boolean }) {
  const old = (await tx.execute(sql`
    select h.id, h.booking_line_id, h.slot_id, h.quantity, s.product_id, s.on_date::text as on_date, s.start_time, h.organization_id
    from hold h join slot s on s.id = h.slot_id
    where h.booking_id = ${bookingId}::uuid and h.status = 'converted'
    order by s.on_date, s.start_time`)).rows as Array<{ id: string, booking_line_id: string, slot_id: string, quantity: number, product_id: string, on_date: string, start_time: string, organization_id: string }>
  const count = placesPlanned(plan)
  const arrivalNo = arrivalIndexes(lines)
  const wanted: Array<HoldNeed & { night: boolean }> = []
  const productIds = new Map<string, string>()
  for (const [i, l] of lines.entries()) {
    const mine = old.filter(h => h.booking_line_id === l.id)
    const night = l.priceBasis === 'night'
    const now = count.get(lineKey(l.productSlug, arrivalNo.get(l.id)))
    // No schedule any more, like one that never had it: its places go back and none are taken, as for a new booking
    if (!plan.stops.find(s => s.product === l.productSlug)?.rules.length) continue
    // Nothing held and nothing to hold: a flight in another's cars, or a departure the host arranged
    if (!mine.length && (!l.productId || (!night && (now == null || how.staffPriced)))) continue
    productIds.set(l.productSlug, mine[0]?.product_id ?? l.productId!)
    const nights = nightsOf(l, lines, plan.quote.nights, mine.length)
    const sold = mine[0]?.quantity ?? Math.max(1, Math.round((l.units ?? 1) / (night && l.units ? nights : 1)))
    wanted.push({
      line: i,
      product: l.productSlug,
      dates: Array.from({ length: night ? nights : 1 }, (_, n) => addDaysIso(plan.quote.date, l.day + n)),
      // A pick-up's time is its flight's, on the line, whatever its cars are booked by
      startTime: l.arrival ? null : mine[0]?.start_time ?? null,
      quantity: how.priceKept ? sold : now ?? sold,
      night
    })
  }
  // The new days' slots, made from each stop's schedule where the nightly job hasn't yet. Only what the schedule runs counts:
  // a time that stopped keeps its slot, closed or not swept yet, while a booking names it
  const runs = new Set<string>()
  const runKey = (productId: string, date: string, time: string) => `${productId} ${date} ${time}`
  for (const need of wanted) {
    const stop = plan.stops.find(s => s.product === need.product)!
    const productId = productIds.get(need.product)!
    const orgId = plan.products.get(need.product)?.organizationId ?? lines[need.line]!.organizationId
    for (const d of need.dates) {
      const made = slotsFor(stop.rules, stop.exceptions, d, 1)
      for (const m of made) if (!m.closed) runs.add(runKey(productId, d, m.startTime))
      if (made.length) await tx.insert(slot).values(made.map(m => ({ organizationId: orgId, productId, ...m }))).onConflictDoNothing({ target: [slot.productId, slot.onDate, slot.startTime] })
    }
  }
  // What the guest ordered in the flat goes too (#793): after the stops, on the same locks. `planOrders()` read its menu and made its slots
  const goes = orders.going.filter(g => g.scheduled)
  for (const [n, g] of goes.entries()) {
    productIds.set(g.item.productSlug, g.item.productId)
    runs.add(runKey(g.item.productId, g.to, g.item.startTime))
    wanted.push({ line: lines.length + n, product: g.item.productSlug, dates: [g.to], startTime: g.item.startTime, quantity: g.item.units, night: false })
  }
  const dates = [...new Set(wanted.flatMap(n => n.dates))].sort()
  const pids = [...new Set(productIds.values())]
  const fresh = wanted.length ? await tx.select({ id: slot.id }).from(slot).where(and(inArray(slot.productId, pids), inArray(slot.onDate, dates))) : []
  if (wanted.length && !fresh.length) throw new BookingError(409, 'Nothing runs on the new day for this booking\'s stops.')
  const ids = [...new Set([...fresh.map(s => s.id), ...old.map(h => h.slot_id)])].sort()
  await lockSlotsAndKin(tx, ids)
  // A stay moved by fewer days than it lasts keeps some of its own nights: its own places there don't count against it
  const running = (await readSlots(tx, { ids: fresh.map(s => s.id) }, { bookingId })).filter(s => runs.has(runKey(s.productId, s.onDate, s.startTime)))
  const times = (product: string, date: string) => running.filter(s => s.productId === productIds.get(product) && s.onDate === date && !s.closed).map(s => s.startTime).sort()
  const needs: HoldNeed[] = wanted.flatMap(({ night, ...n }) => {
    // Each night on its own slot: check-in times change, and may differ by weekday
    if (night) return n.dates.map(d => ({ ...n, dates: [d], startTime: times(n.product, d)[0] ?? '' }))
    const now = times(n.product, n.dates[0]!)
    if (!n.startTime || !now.length || now.includes(n.startTime)) return [n.startTime === '' && now.length && !now.includes('') ? { ...n, startTime: null } : n]
    // Any time that day now, so the time it was booked for still stands
    if (now.includes('')) return [{ ...n, startTime: '' }]
    throw new BookingError(409, `${lines[n.line]?.label ?? goes[n.line - lines.length]!.item.label} doesn't run at ${n.startTime} on the new day. Pick another day, or cancel and book again at another time.`)
  })
  const fit = allocate(needs, productIds, running, await readStaySpace(tx, needs.length ? pids : [], dates[0] ?? '', dates.at(-1) ?? '', { bookingId }))
  if (!fit.ok) {
    const counts = how.priceKept ? [] : countChanges(lines, planned)
    const labels = [...lines.filter(l => fit.full.includes(l.productSlug)).map(l => needsNow(l.label, counts.find(c => c.line === l.id))), ...goes.filter(g => fit.full.includes(g.item.productSlug)).map(g => g.item.label)]
    throw new BookingError(409, `No room on the new day for ${labels.join(', ')}.`, { full: [...new Set(fit.full)] })
  }
  for (const h of old) {
    await tx.execute(sql`update slot set booked = greatest(0, booked - ${h.quantity}), updated_at = now() where id = ${h.slot_id}::uuid`)
    await tx.update(hold).set({ status: 'released' }).where(eq(hold.id, h.id))
  }
  for (const h of fit.holds) {
    const line = lines[h.line]
    const g = goes[h.line - lines.length]
    await tx.insert(hold).values({ organizationId: lines[0]!.organizationId, bookingId, bookingLineId: line?.id ?? g!.item.bookingLineId!, stayOrderItemId: g?.item.id ?? null, slotId: h.slotId, quantity: h.quantity, expiresAt: new Date(), status: 'converted' })
    await tx.execute(sql`update slot set booked = booked + ${h.quantity}, updated_at = now() where id = ${h.slotId}::uuid`)
  }
  for (const [i, line] of lines.entries()) {
    const first = fit.holds.find(h => h.line === i)
    // A pick-up keeps its landing time (#540); a stay arrives at its first night's check-in time
    if (first && !line.arrival && (first.startTime || line.priceBasis === 'night')) await tx.update(bookingLine).set({ startTime: first.startTime }).where(eq(bookingLine.id, line.id))
  }
}

/** Where the trip's own departures go on the new day, and how many places each takes there, as `movePlaces()` gives them */
async function stopPlaces(b: typeof booking.$inferSelect, lines: LineRow[], plan: PlannedDay, priceKept: boolean): Promise<StopPlaces> {
  const held = new Map((await getAdminDB().select({ line: hold.bookingLineId, n: hold.quantity }).from(hold).where(and(eq(hold.bookingId, b.id), eq(hold.status, 'converted')))).map(h => [h.line, h.n]))
  const count = placesPlanned(plan)
  return lines.flatMap((l) => {
    const now = count.get(l.productSlug)
    const sold = held.get(l.id)
    if (!l.productId || l.priceBasis === 'night' || now == null || (sold == null && staffPriced(b))) return []
    return [{ productId: l.productId, date: addDaysIso(plan.quote.date, l.day), time: l.startTime, quantity: priceKept ? sold ?? l.units ?? 1 : now }]
  })
}

type Refunded = typeof paymentRefund.$inferSelect
/** What refunds made for a cheaper day have off the price once the trip costs `newTripPesewas` (#1062, D395): none on an order from the flat, or when it costs no less */
function cheaperBy(b: { totalPesewas: number | null, inStayPesewas: number }, newTripPesewas: number | null, payments: Array<typeof payment.$inferSelect>, refunds: Refunded[]) {
  const was = tripTotal(b)
  if (was == null || newTripPesewas == null) return []
  return takeOffPrice(tripMoney(payments, refunds).refunds.sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime()), was, newTripPesewas)
}
const withPriceOff = (refunds: Refunded[], off: { id: string, priceOffPesewas: number }[]): Refunded[] =>
  refunds.map(r => ({ ...r, priceOffPesewas: off.find(x => x.id === r.id)?.priceOffPesewas ?? r.priceOffPesewas }))

interface SharesBy { by: 'organiser' | 'everyone', min: number }
/** The shares on the trip's new total (#965, D393), or the refusal: a new day never takes a share below what its payer has paid */
async function movedShares(db: Pick<Tx, 'select'>, bookingId: string, tripTotalPesewas: number, how: SharesBy, payments: Array<typeof payment.$inferSelect>, refunds: Refunded[], off: ReturnType<typeof cheaperBy>) {
  const payers = await db.select().from(bookingPayer).where(eq(bookingPayer.bookingId, bookingId))
  const took: Record<string, number> = {}
  for (const r of off) {
    const payer = payments.find(p => p.id === r.paymentId)!.payerId
    took[payer] = (took[payer] ?? 0) + r.tookPesewas
  }
  const trip = tripMoney(payments, [...withPriceOff(refunds, off), ...await changesOwedBack(db as Tx, bookingId)])
  const r = sharesAfterMove(payers, trip.payments, trip.refunds, tripTotalPesewas, how.by, how.min, took)
  if ('error' in r) throw new BookingError(409, r.error)
  return { ...r, payers }
}

/** What weather changes still owe back, however the booking is paid */
const changesStillOwed = async (db: Parameters<typeof changesUnsent>[0], id: string) => await changesUnsent(db, id) + await owedBackPesewas(db, id)

/** What has been paid for the trip itself, less refunds sent or on their way (D310) */
function tripPaid(payments: Array<typeof payment.$inferSelect>, refunds: Array<typeof paymentRefund.$inferSelect>): number {
  const trip = tripMoney(payments, refunds)
  const m = bookingMoney(trip.payments, trip.refunds)
  return Math.max(0, m.netPesewas - m.refundPendingPesewas)
}

type LineRow = typeof bookingLine.$inferSelect
/** The booking's own order. A stay's extra night has the stay's place in it (D261), so by day after that: the stay starts on its first line's day (#905) */
const inOrder = (a: LineRow, b: LineRow) => a.sortOrder - b.sortOrder || a.day - b.day
const lineKey = (product: string, arrival: number | undefined) => arrival == null ? product : `${product}#${arrival}`

/** Each pick-up line's place among its product's arrivals, in the booking's order (#540) */
function arrivalIndexes(lines: LineRow[]): Map<string, number> {
  const out = new Map<string, number>()
  const seen = new Map<string, number>()
  for (const l of [...lines].sort(inOrder)) {
    if (!l.arrival) continue
    const n = seen.get(l.productSlug) ?? 0
    out.set(l.id, n)
    seen.set(l.productSlug, n + 1)
  }
  return out
}

/** How many places each stop of the new day takes, counted as a new booking's are (`holdNeeds()`), by `lineKey()` */
function placesPlanned(plan: PlannedDay): Map<string, number> {
  const scheduled = new Set(plan.stops.filter(s => s.rules.length).map(s => s.product))
  return new Map(holdNeeds(plan.quote, plan.stops, scheduled).map((n) => {
    const l = plan.quote.lines[n.line]!
    return [lineKey(l.product, l.arrival), n.quantity]
  }))
}

/**
 * How many nights a stay's line was sold for: as its own words say ("1 room ×
 * 2 nights", the quote engine's), else as many as it holds, else to the same
 * stay's next line (D261) or the day they leave. Neither the trip nor the holds
 * will do alone: another stay's extra night makes the trip longer, and a paid
 * quote holds no place on a night that had no slot yet (#274).
 */
function nightsOf(l: LineRow, lines: LineRow[], nights: number, held = 0): number {
  const said = Number(/× (\d+) nights?$/.exec(l.unitLabel ?? '')?.[1] ?? 0)
  return said || held || Math.max(1, Math.min(nights, ...lines.filter(x => x.productSlug === l.productSlug && x.day > l.day).map(x => x.day)) - l.day)
}

/** What one of the booking's lines is on the new day: its own nights where a stay is on two lines (#834), and what changes in its partner's pay (#835) */
type PlannedLine = QuoteLine & { pay: ReturnType<typeof netAfterMove> }

/**
 * The new day's price for each line of the booking. The plan has one stop a
 * product, for the whole trip; a stay's line has its own nights (#834, D364).
 * One more night after a weather change (D261) is a second line of the same
 * stay; before #914 it left any other stay on the trip a night short of its end. So
 * each is priced for the nights it holds, else from its day to the same
 * stay's next line, and the lines always add up to the total.
 */
async function planLines(b: typeof booking.$inferSelect, lines: LineRow[], plan: PlannedDay): Promise<Map<string, PlannedLine>> {
  const out = new Map<string, PlannedLine>()
  const arrivalNo = arrivalIndexes(lines)
  // For the same few as the plan has it for (#829): on its own, a flat's share is the group
  const few = new Map(stopsOfLines(lines, b.guests).map(s => [s.product, s.guests]))
  const held = new Map((await getAdminDB().select({ line: hold.bookingLineId, n: sql<number>`count(*)::int` }).from(hold).where(and(eq(hold.bookingId, b.id), eq(hold.status, 'converted'))).groupBy(hold.bookingLineId)).map(h => [h.line, h.n]))
  for (const l of lines) {
    const key = lineKey(l.productSlug, arrivalNo.get(l.id))
    const line = plan.quote.lines.find(q => lineKey(q.product, q.arrival) === key)
    if (!line) continue
    if (l.priceBasis !== 'night') {
      out.set(l.id, { ...line, pay: {} })
      continue
    }
    const until = l.day + nightsOf(l, lines, plan.quote.nights, held.get(l.id))
    const own = until === plan.quote.nights && line.day === l.day
      ? plan
      : await planDay({ theme: b.themeSlug, date: plan.quote.date, guests: few.get(l.productSlug) ?? b.guests, nights: until, stops: [{ product: l.productSlug, day: l.day }] }, { bookingId: b.id })
    const mine = own === plan ? line : own.quote.lines[0]!
    // Which nights are weekday, weekend and peak, before and after, by the stay's own dates: never by what the guest or a company's card paid
    const rates = own.stops.find(s => s.product === l.productSlug)?.rates
    const kinds = (first: string) => nightGroups(0, rates, Array.from({ length: until - l.day }, (_, n) => addDaysIso(first, l.day + n))).map(g => `${g.rate}:${g.nights}`).join()
    const partner = own.products.get(l.productSlug)
    out.set(l.id, { ...mine, pay: netAfterMove(l, { units: mine.units, sameNights: kinds(b.onDate) === kinds(plan.quote.date) }, partner ?? null) })
  }
  return out
}

const needsNow = (label: string, c?: { from: string, to: string }) => c ? `${label}, which now needs ${c.to} (${c.from} booked)` : label

/** The stops whose number of cars, groups, rooms or people isn't what was booked, in words: "1 car" → "2 cars" */
function countChanges(lines: LineRow[], planned: Map<string, PlannedLine>) {
  const arrivalNo = arrivalIndexes(lines)
  return lines.flatMap((l) => {
    const p = planned.get(l.id)
    return l.units != null && p?.units != null && p.units !== l.units ? [{ key: lineKey(l.productSlug, arrivalNo.get(l.id)), line: l.id, label: l.label, from: l.unitLabel || String(l.units), to: p.unitLabel || String(p.units) }] : []
  })
}

/** The cars its flights home were booked with (#644), in the order of `stopsOfLines()` */
function carsOfLines(lines: LineRow[]): Map<string, Array<{ day: number, at: string }>> {
  const by = new Map<string, Array<{ day: number, at: string }>>()
  for (const l of [...lines].sort(inOrder)) if (l.arrival?.out && l.startTime) by.set(l.productSlug, [...(by.get(l.productSlug) ?? []), { day: l.day, at: l.startTime.slice(0, 5) }])
  return by
}

/** The rides its flights share (#737, D333), in the order of `stopsOfLines()`: whoever booked chose them, so a move never breaks one up */
function ridesOfLines(lines: LineRow[]): Map<string, Array<Ride | null>> {
  const by = new Map<string, Array<Ride | null>>()
  for (const l of [...lines].sort(inOrder)) if (l.arrival) by.set(l.productSlug, [...(by.get(l.productSlug) ?? []), l.arrival.ride ?? null])
  return by
}

/** Its rides priced by the trip (#1121, D531): a move keeps the trip, and what it cost the guest and owes its owner */
export const tripsOfLines = (lines: Pick<LineRow, 'productSlug' | 'trip' | 'unitPricePesewas' | 'unitNetPesewas'>[]) => new Map(lines.flatMap(l => l.trip ? [[l.productSlug, { trip: l.trip, guestPesewas: l.unitPricePesewas, netPesewas: l.unitNetPesewas }] as const] : []))

/** A stop as the planner sends it to be priced */
export interface MovedStop { product: string, day: number, guests?: number, arrivals?: Array<{ flight: string, at: string, day: number, people: number, childSeats: number, bags: number, out?: true }> }

/** The booking's stops as the planner sends them: one stop a product, for those of the group it was booked for (#829, D363), a pick-up's arrivals together on it (#540, D262) */
export function stopsOfLines(lines: LineRow[], guests: number): MovedStop[] {
  const by = new Map<string, MovedStop>()
  const sorted = [...lines].sort(inOrder)
  const few = groupShares(sorted, guests)
  for (const l of sorted) {
    const share = few.get(l.productSlug)
    const s = by.get(l.productSlug) ?? { product: l.productSlug, day: l.day, ...(share ? { guests: share } : {}) }
    // A departure's day is its flight's, which may be the one after its car's (#644)
    if (l.arrival) {
      const { nextDay, ...a } = l.arrival
      s.arrivals = [...(s.arrivals ?? []), { flight: '', ...a, day: l.day + (nextDay ? 1 : 0) }]
    }
    by.set(l.productSlug, s)
  }
  return [...by.values()]
}
