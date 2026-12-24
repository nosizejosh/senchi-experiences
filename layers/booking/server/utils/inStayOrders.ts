/**
 * In-stay orders (#66, D310 to D313): the menu, placing and paying for an
 * order, putting it on the booking once Paystack's own record agrees, and
 * telling the host and the partner who supplies it. docs/code/62-in-stay.md
 *
 * Money: the server prices every item with the quote engine (D35, D39). An
 * order is paid by itself: its payment points at it (`payment.stay_order_id`)
 * and is never the trip's own money (`booking.in_stay_pesewas`). It joins the
 * booking only in `settleOrderPayment()`, called from `settleCharge()`.
 */
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm'
import { booking, bookingLine, bookingPayer, hold, hostPush, member, organization, partnerProfile, partnership, payment, product, scheduleException, scheduleRule, stayOrder, stayOrderItem, stayTap, stayUnit, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { resendInstance } from '~~/server/utils/drivers'
import { safeSubject } from '~~/server/utils/outbox'
import { sendPush } from '~~/server/utils/push'
import { gsmText, sendSms } from '~~/server/utils/sms'
import { partnerSide } from '../../../catalogue/server/utils/planQuote'
import { ownTerms } from '../../../catalogue/shared/utils/cancellation'
import { addDaysIso, quoteDay, type PriceBasis } from '../../../catalogue/shared/utils/quote'
import { slotsFor } from '../../../catalogue/shared/utils/slots'
import { initializeCheckout } from '../../../payments/server/utils/paystack'
import { nextAttempt, paymentReference, receiptEmail } from '../../shared/utils/payments'
import { receiptSettings } from '../../shared/utils/receipt'
import { forPeople, guestItemWords, isUnitCode, lastFour, MENU_GROUPS, menuGroup, offeredTimes, stayingOn, stayWindow, type CantReason, type ItemStatus, type MenuGroup, type OfferedTime, type OfferSlot } from '../../shared/utils/inStay'
import { IN_STAY_RULES } from '../../shared/utils/inStayRules'
import { checkBookingToken, requestHash } from './bookingLink'
import { refreshBookingTaxes } from './bookingTaxes'
import { checkStayPass, passBooking, stayPass } from './inStayPass'
import { queueVerify } from './paymentJobs'
import { CHECKOUT_REUSE_MINUTES } from './startCheckout'
import { BookingError } from './submitBooking'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type BookingRow = typeof booking.$inferSelect
type Unit = typeof stayUnit.$inferSelect & { hostName: string, hostSlug: string }
export interface Stay { b: BookingRow, from: string, until: string, lineId: string }

const today = (now: Date) => now.toISOString().slice(0, 10)
const cedis = (p: number) => `GH₵${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
/** Places on a thing with no schedule: it holds none, so it never runs out */
const NO_LIMIT = 9999

/* --------------------------------------------------------- who is staying */

/** The flat a card names, while its card is on; null otherwise */
export async function unitByCode(code: string): Promise<Unit | null> {
  if (!isUnitCode(code)) return null
  const [u] = await getAdminDB().select({ unit: stayUnit, hostName: organization.name, hostSlug: organization.slug }).from(stayUnit)
    .innerJoin(organization, eq(organization.id, stayUnit.organizationId)).where(and(eq(stayUnit.code, code), eq(stayUnit.active, true))).limit(1)
  return u ? { ...u.unit, hostName: u.hostName, hostSlug: u.hostSlug } : null
}

/** A booking's stay in this flat, whatever the day; null when it has none there or isn't going ahead */
async function stayOf(unit: { organizationId: string, productId: string }, code: string): Promise<Stay | null> {
  const db = getAdminDB()
  const [b] = await db.select().from(booking).where(and(eq(booking.code, code), eq(booking.organizationId, unit.organizationId))).limit(1)
  if (!b || !['confirmed', 'balance_due', 'paid'].includes(b.status)) return null
  const lines = await db.select({ id: bookingLine.id, productId: bookingLine.productId, onDate: bookingLine.onDate, status: bookingLine.status }).from(bookingLine).where(eq(bookingLine.bookingId, b.id))
  const w = stayWindow(lines, unit.productId, { date: b.onDate, nights: b.nights })
  return w ? { b, ...w, lineId: lines.find(l => l.productId === unit.productId && l.status === 'accepted')!.id } : null
}

const notHere = (unit: Unit) => new BookingError(404, `I can't match that to someone staying in ${unit.label} now. Check the code and the four digits.`)

/** Opens the menu for a phone (D310): with the booking's own link, or its code and the last four digits of the phone that booked */
export async function openStay(unit: Unit, by: { booking: string, token: string } | { booking: string, last4: string }, now = new Date()) {
  const stay = await stayOf(unit, by.booking)
  const known = !!stay && ('token' in by ? checkBookingToken(stay.b.id, by.token) : lastFour(stay.b.contactPhone) !== null && lastFour(stay.b.contactPhone) === by.last4)
  // One answer for every mismatch, so nobody learns who is staying or which part was wrong
  if (!stay || !known || !stayingOn(stay, today(now))) throw notHere(unit)
  return { pass: stayPass(unit.code, stay.b, stay.until), until: stay.until }
}

/** The stay a phone's pass names, checked again on every request: staying today, and this card's code */
export async function stayByPass(unit: Unit, pass: string, now = new Date()): Promise<Stay> {
  const code = passBooking(pass)
  const stay = code ? await stayOf(unit, code) : null
  if (!stay || !checkStayPass(unit.code, stay.b.id, pass, now.getTime()) || !stayingOn(stay, today(now))) throw new BookingError(401, `Your stay in ${unit.label} has ended, or this card was replaced.`)
  return stay
}

/** Why this booking can't order just now; null when it can */
const cantOrder = (b: BookingRow) => b.status === 'paid' && !b.onCreditAt ? null : b.onCreditAt ? 'Your company is paying for this stay, so ask a person to add something.' : 'The rest of your stay is still to pay. Pay it on your booking\'s page first, or ask a person.'

/* --------------------------------------------------------------- the menu */

async function menuRows(db: Db | Tx, organizationId: string, slugs?: string[]) {
  return db.select({ p: product, supplier: organization.name, rateBasis: partnership.rateBasis, agreementCommission: partnership.commissionPercent, agreementScale: partnership.cancellationScale })
    .from(product).innerJoin(organization, eq(organization.id, product.supplierOrganizationId)).leftJoin(partnership, eq(partnership.id, product.partnershipId))
    .where(and(eq(product.organizationId, organizationId), eq(product.status, 'published'), inArray(product.inStay, ['also', 'only']), eq(product.bookingMode, 'instant'), eq(product.airportPickup, false), sql`${product.guestPricePesewas} > 0`, slugs ? inArray(product.slug, slugs) : undefined))
    .orderBy(asc(product.name))
}
type MenuRow = Awaited<ReturnType<typeof menuRows>>[number]

/** Every departure of these products in the stay with its free places: the slots as they are, or as the schedule would make them */
async function slotsOf(db: Db | Tx, rows: MenuRow[], from: string, until: string): Promise<Map<string, OfferSlot[]>> {
  const out = new Map<string, OfferSlot[]>()
  const ids = rows.map(r => r.p.id)
  if (!ids.length) return out
  const days = Math.round((Date.parse(until) - Date.parse(from)) / 86_400_000) + 1
  const [rules, exceptions, made] = await Promise.all([
    db.select().from(scheduleRule).where(inArray(scheduleRule.productId, ids)),
    db.select().from(scheduleException).where(and(inArray(scheduleException.productId, ids), gte(scheduleException.onDate, from), lte(scheduleException.onDate, until))),
    db.execute(sql`
      select s.product_id, s.on_date::text as on_date, s.start_time, s.closed, s.capacity - s.booked - coalesce((select sum(h.quantity) from hold h where h.slot_id = s.id and h.status = 'active' and h.expires_at > now()), 0)::int as free
      from slot s where s.product_id in (${sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)}) and s.on_date between ${from}::date and ${until}::date`)
  ])
  const have = new Map((made.rows as Array<{ product_id: string, on_date: string, start_time: string, closed: boolean, free: number }>).map(s => [`${s.product_id} ${s.on_date} ${s.start_time.slice(0, 5)}`, s]))
  for (const r of rows) {
    const own = rules.filter(x => x.productId === r.p.id)
    const plan = own.length ? slotsFor(own, exceptions.filter(x => x.productId === r.p.id), from, days) : Array.from({ length: days }, (_, i) => ({ onDate: addDaysIso(from, i), startTime: '', capacity: NO_LIMIT, closed: false }))
    out.set(r.p.id, plan.map((s) => {
      const real = have.get(`${r.p.id} ${s.onDate} ${s.startTime.slice(0, 5)}`)
      return { date: s.onDate, time: s.startTime.slice(0, 5), free: real ? Number(real.free) : s.capacity, closed: real?.closed ?? s.closed }
    }))
  }
  return out
}

/** One thing's price for so many people, from the quote engine (D39): units, unit price and amount */
function priceOf(r: MenuRow, people: number, date: string) {
  const [line] = quoteDay([{ product: r.p.slug, label: r.p.name, kind: r.p.kind, priceBasis: r.p.priceBasis as PriceBasis, guestPricePesewas: r.p.guestPricePesewas, minGuests: r.p.minGuests, maxGuests: r.p.maxGuests, bookingMode: 'instant', rules: [], exceptions: [] }], { date, guests: people, depositPercent: 100 }).lines
  return line && line.units && line.unitPricePesewas && line.amountPesewas ? { units: line.units, unitLabel: line.unitLabel, unitPricePesewas: line.unitPricePesewas, amountPesewas: line.amountPesewas } : null
}
/** People a thing is for: chosen for a price per person, everyone staying for a set-up or a car */
const peopleFor = (r: MenuRow, asked: number, b: BookingRow) => r.p.priceBasis === 'per_person' ? asked : b.guests

export interface MenuItem {
  product: string, name: string, line: string | null, by: string | null, group: MenuGroup
  perPerson: boolean, unitPricePesewas: number, unitWords: string, minPeople: number, maxPeople: number
  noticeHours: number, times: OfferedTime[], why: 'too_late' | 'full' | 'closed' | null
}

export async function stayMenu(unit: Unit, stay: Stay, now = new Date()) {
  const db = getAdminDB()
  const rules = await rulesNow(IN_STAY_RULES, unit.organizationId)
  const rows = await menuRows(db, unit.organizationId)
  const slots = await slotsOf(db, rows, today(now), stay.until)
  const items: MenuItem[] = []
  for (const r of rows) {
    const one = priceOf(r, peopleFor(r, r.p.minGuests, stay.b), today(now))
    if (!one) continue
    const perPerson = r.p.priceBasis === 'per_person'
    const all = slots.get(r.p.id) ?? []
    const { times, why } = offeredTimes(all, { kind: r.p.kind, noticeHours: r.p.noticeHours, need: one.units, stay, checkoutHour: rules.checkoutHour, now })
    items.push({
      product: r.p.slug, name: r.p.name, line: r.p.description, by: r.p.supplierOrganizationId === unit.organizationId ? null : r.supplier, group: menuGroup(r.p.kind, all.map(s => s.time)),
      perPerson, unitPricePesewas: perPerson ? one.unitPricePesewas : one.amountPesewas, unitWords: perPerson ? 'a person' : r.p.priceBasis === 'car' ? (one.units === 1 ? 'a car' : `for ${one.units} cars`) : '',
      minPeople: r.p.minGuests, maxPeople: Math.max(r.p.minGuests, Math.min(rules.maxPeople, r.p.maxGuests ?? rules.maxPeople)), noticeHours: r.p.noticeHours, times, why
    })
  }
  items.sort((a, b) => MENU_GROUPS.indexOf(a.group) - MENU_GROUPS.indexOf(b.group) || a.name.localeCompare(b.name))
  return {
    unit: unit.label, host: unit.hostName, firstName: stay.b.contactName.split(' ')[0] ?? '', guests: stay.b.guests, today: today(now), until: stay.until, theme: stay.b.themeSlug,
    cant: cantOrder(stay.b), items, orders: await ordersOf(stay.b.id, unit.id, now)
  }
}

/* ----------------------------------------------- the guest's own orders */

export interface GuestOrder {
  id: string, status: string, endedReason: string | null, totalPesewas: number, holdUntil: string | null, paying: boolean
  /** Paid, but not kept: all of it goes back (D311) */
  moneyBack: boolean
  items: Array<{ id: string, label: string, date: string, time: string, amountPesewas: number, status: ItemStatus, refundSent: boolean, title: string, line: string | null, askPerson: boolean }>
}

/** A booking's orders as its guest reads them, newest first; without `unitId`, from every flat it has */
export async function ordersOf(bookingId: string, unitId?: string, now = new Date()): Promise<GuestOrder[]> {
  const db = getAdminDB()
  // One not paid in time shows only while its card is open on the phone that made it, so it isn't listed after an hour
  const orders = await db.select().from(stayOrder).where(and(eq(stayOrder.bookingId, bookingId), unitId ? eq(stayOrder.unitId, unitId) : undefined, sql`(${stayOrder.status} <> 'ended' or ${stayOrder.updatedAt} > now() - interval '1 hour')`)).orderBy(desc(stayOrder.createdAt))
  if (!orders.length) return []
  const ids = orders.map(o => o.id)
  const [items, taps, pays, trip] = await Promise.all([
    db.select().from(stayOrderItem).where(inArray(stayOrderItem.orderId, ids)).orderBy(asc(stayOrderItem.onDate), asc(stayOrderItem.startTime), asc(stayOrderItem.createdAt)),
    db.select({ item: stayTap.itemId, name: userTable.name }).from(stayTap).innerJoin(stayOrderItem, eq(stayOrderItem.id, stayTap.itemId)).leftJoin(userTable, eq(userTable.id, stayTap.byUserId)).where(and(inArray(stayOrderItem.orderId, ids), eq(stayTap.result, 'applied'))).orderBy(asc(stayTap.tappedAt)),
    db.select({ order: payment.stayOrderId, status: payment.status }).from(payment).where(inArray(payment.stayOrderId, ids)),
    db.select({ status: booking.status }).from(booking).where(eq(booking.id, bookingId)).limit(1)
  ])
  const ended = ['cancelled', 'refunded'].includes(trip[0]!.status)
  const { unseenMinutes } = await rulesNow(IN_STAY_RULES, orders[0]!.organizationId)
  const who = new Map(taps.map(t => [t.item, t.name?.split(' ')[0]]))
  return orders.map(o => ({
    id: o.id, status: o.status, endedReason: o.endedReason, totalPesewas: o.totalPesewas,
    holdUntil: o.status === 'awaiting_payment' ? o.holdUntil.toISOString() : null,
    paying: o.status === 'awaiting_payment' && pays.some(p => p.order === o.id && p.status === 'initialized'),
    moneyBack: o.status === 'ended' && pays.some(p => p.order === o.id && p.status === 'success'),
    items: items.filter(i => i.orderId === o.id).map((i) => {
      const status = i.status as ItemStatus
      const words = guestItemWords({ status, statusAt: i.statusAt?.toISOString() ?? null, paidAt: o.paidAt?.toISOString() ?? null, cantReason: i.cantReason as CantReason | null, refundSent: !!i.refundId, amount: cedis(i.amountPesewas) }, { host: who.get(i.id) ?? 'your host', unseenMinutes, now, ended })
      return { id: i.id, label: forPeople(i.label, i.priceBasis, i.people), date: i.onDate, time: i.startTime, amountPesewas: i.amountPesewas, status, refundSent: !!i.refundId, ...words }
    })
  }))
}

/** For the booking's own page (D311): its orders, and while it is staying in a flat whose card is on, that flat's menu */
export async function bookingInStay(b: BookingRow, now = new Date()) {
  const orders = await ordersOf(b.id, undefined, now)
  if (b.status !== 'paid') return { orders, menus: [] }
  const db = getAdminDB()
  const [units, lines] = await Promise.all([
    db.select({ productId: stayUnit.productId, label: stayUnit.label, code: stayUnit.code }).from(stayUnit).where(and(eq(stayUnit.organizationId, b.organizationId), eq(stayUnit.active, true))),
    db.select({ productId: bookingLine.productId, onDate: bookingLine.onDate, status: bookingLine.status }).from(bookingLine).where(eq(bookingLine.bookingId, b.id))
  ])
  const here = units.filter((u) => { const w = stayWindow(lines, u.productId, { date: b.onDate, nights: b.nights }); return w && stayingOn(w, today(now)) })
  return { orders, menus: here.map(u => ({ unit: u.label, path: `/in/${u.code}` })) }
}

/* ----------------------------------------------------- placing and paying */

export interface OrderInput { items: Array<{ product: string, date: string, time: string, people: number }>, note?: string, idempotencyKey: string, expectedTotalPesewas: number }

/**
 * Places an order (D311): each thing priced and checked again by the server,
 * its places held under the slots' locks for the time to pay, and an earlier
 * order of this booking still waiting to be paid let go. Nothing is on the
 * booking yet. The same key again gives the same order.
 */
export async function placeOrder(unit: Unit, stay: Stay, input: OrderInput, now = new Date()): Promise<{ id: string, created: boolean }> {
  const db = getAdminDB()
  const hash = requestHash({ unit: unit.id, booking: stay.b.id, items: input.items, note: input.note ?? '' })
  const replay = (o: { id: string, requestHash: string, bookingId: string }) => {
    if (o.bookingId !== stay.b.id || o.requestHash !== hash) throw new BookingError(409, 'That order was already sent with different things. Start it again.')
    return { id: o.id, created: false }
  }
  const [had] = await db.select().from(stayOrder).where(eq(stayOrder.idempotencyKey, input.idempotencyKey)).limit(1)
  if (had) return replay(had)
  const cant = cantOrder(stay.b)
  if (cant) throw new BookingError(409, cant)
  const rules = await rulesNow(IN_STAY_RULES, unit.organizationId)
  const rows = await menuRows(db, unit.organizationId, input.items.map(i => i.product))
  const slots = await slotsOf(db, rows, today(now), stay.until)
  const priced = input.items.map((i) => {
    const r = rows.find(x => x.p.slug === i.product)
    if (!r) throw new BookingError(409, 'Something in your order isn\'t on the menu any more. Look again.', { menuChanged: true })
    const people = peopleFor(r, i.people, stay.b)
    if (r.p.priceBasis === 'per_person' && (people < r.p.minGuests || people > Math.max(r.p.minGuests, Math.min(rules.maxPeople, r.p.maxGuests ?? rules.maxPeople)))) throw new BookingError(400, `${r.p.name} can't be ordered for ${people}.`)
    const price = priceOf(r, people, i.date)
    if (!price) throw new BookingError(409, `${r.p.name} has no price just now. Ask a person.`)
    const { times } = offeredTimes(slots.get(r.p.id) ?? [], { kind: r.p.kind, noticeHours: r.p.noticeHours, need: price.units, stay, checkoutHour: rules.checkoutHour, now })
    if (!times.some(t => t.date === i.date && t.time === i.time)) throw new BookingError(409, `${r.p.name} can't be ordered for that time any more. Pick another.`, { menuChanged: true })
    return { r, i, people, price, scheduled: (slots.get(r.p.id) ?? []).some(s => s.free < NO_LIMIT) }
  })
  const total = priced.reduce((n, x) => n + x.price.amountPesewas, 0)
  if (total !== input.expectedTotalPesewas) throw new BookingError(409, `The price is now ${cedis(total)}. Look again before you pay.`, { menuChanged: true, totalPesewas: total })
  for (const x of priced) if (x.scheduled) await makeSlots(x.r.p, x.i.date)
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from booking where id = ${stay.b.id}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, stay.b.id)).limit(1)
    if (cantOrder(b!)) throw new BookingError(409, cantOrder(b!)!)
    // Two taps at once: the first made it, under the lock
    const [twin] = await tx.select().from(stayOrder).where(eq(stayOrder.idempotencyKey, input.idempotencyKey)).limit(1)
    if (twin) return replay(twin)
    const waiting = await tx.select({ id: stayOrder.id }).from(stayOrder).where(and(eq(stayOrder.bookingId, b!.id), eq(stayOrder.status, 'awaiting_payment')))
    for (const w of waiting) await letGo(tx, w.id, 'replaced')
    const [{ until }] = (await tx.execute(sql`select now() + make_interval(mins => ${rules.payMinutes}) as until`)).rows as Array<{ until: Date | string }>
    const holdUntil = new Date(until)
    const [o] = await tx.insert(stayOrder).values({ organizationId: unit.organizationId, bookingId: b!.id, unitId: unit.id, idempotencyKey: input.idempotencyKey, requestHash: hash, totalPesewas: total, note: input.note?.trim() || null, holdUntil }).returning({ id: stayOrder.id })
    const needs: Array<{ itemId: string, productId: string, date: string, time: string, quantity: number, name: string }> = []
    for (const x of priced) {
      const p = x.r.p
      const side = partnerSide({ organizationId: p.organizationId, supplierOrganizationId: p.supplierOrganizationId, rateBasis: x.r.rateBasis, netRatePesewas: p.netRatePesewas, guestPricePesewas: p.guestPricePesewas, commissionPercent: p.commissionPercent, agreementCommission: x.r.agreementCommission, partnerCancellation: p.partnerCancellation, agreementScale: x.r.agreementScale })
      const [it] = await tx.insert(stayOrderItem).values({ organizationId: unit.organizationId, orderId: o!.id, bookingId: b!.id, productId: p.id, supplierOrganizationId: p.supplierOrganizationId, productSlug: p.slug, label: p.name, priceBasis: p.priceBasis, onDate: x.i.date, startTime: x.i.time, people: x.people, ...x.price, unitNetPesewas: side.unitNetPesewas, partnerTerms: side.partnerTerms, refundTiers: ownTerms(p.partnerCancellation) }).returning({ id: stayOrderItem.id })
      if (x.scheduled) needs.push({ itemId: it!.id, productId: p.id, date: x.i.date, time: x.i.time, quantity: x.price.units, name: p.name })
    }
    await holdPlaces(tx, b!, stay.lineId, needs, holdUntil)
    return { id: o!.id, created: true }
  })
}

/** The day's slots of one product, made from its schedule where the nightly job hasn't yet */
async function makeSlots(p: { id: string, organizationId: string }, date: string) {
  const db = getAdminDB()
  const [rules, exceptions] = await Promise.all([db.select().from(scheduleRule).where(eq(scheduleRule.productId, p.id)), db.select().from(scheduleException).where(and(eq(scheduleException.productId, p.id), eq(scheduleException.onDate, date)))])
  for (const s of slotsFor(rules, exceptions, date, 1)) await db.execute(sql`insert into slot (id, organization_id, product_id, on_date, start_time, capacity, closed) values (gen_random_uuid(), ${p.organizationId}::uuid, ${p.id}::uuid, ${s.onDate}::date, ${s.startTime}, ${s.capacity}, ${s.closed}) on conflict (product_id, on_date, start_time) do nothing`)
}

/** Holds each need on its slot, all locked in id order; one that no longer fits refuses the whole order */
async function holdPlaces(tx: Tx, b: BookingRow, stayLineId: string, needs: Array<{ itemId: string, productId: string, date: string, time: string, quantity: number, name: string }>, until: Date) {
  if (!needs.length) return
  const found = (await tx.execute(sql`select id, product_id, on_date::text as on_date, start_time from slot where ${sql.join(needs.map(n => sql`(product_id = ${n.productId}::uuid and on_date = ${n.date}::date and start_time = ${n.time})`), sql` or `)} order by id for update`)).rows as Array<{ id: string, product_id: string, on_date: string, start_time: string }>
  for (const n of needs) {
    const s = found.find(x => x.product_id === n.productId && x.on_date === n.date && x.start_time.slice(0, 5) === n.time)
    if (!s || await freePlaces(tx, s.id) < n.quantity) throw new BookingError(409, `${n.name} just filled up for that time. Pick another.`, { menuChanged: true })
    // Hangs from the stay's own line until the order is paid and has lines of its own
    await tx.insert(hold).values({ organizationId: b.organizationId, bookingId: b.id, bookingLineId: stayLineId, slotId: s.id, quantity: n.quantity, expiresAt: until, status: 'active', stayOrderItemId: n.itemId })
    await tx.execute(sql`update slot set held = held + ${n.quantity}, updated_at = now() where id = ${s.id}::uuid`)
  }
}

async function freePlaces(tx: Tx, slotId: string): Promise<number> {
  const [r] = (await tx.execute(sql`select s.closed, s.capacity - s.booked - coalesce((select sum(h.quantity) from hold h where h.slot_id = s.id and h.status = 'active' and h.expires_at > now()), 0)::int as free from slot s where s.id = ${slotId}::uuid`)).rows as Array<{ closed: boolean, free: number }>
  return !r || r.closed ? 0 : Number(r.free)
}

/** Ends an unpaid order: its places go back */
async function letGo(tx: Tx, orderId: string, reason: 'unpaid' | 'full' | 'replaced' | 'booking_ended') {
  const held = (await tx.execute(sql`select h.id, h.slot_id, h.quantity from hold h join stay_order_item i on i.id = h.stay_order_item_id where i.order_id = ${orderId}::uuid and h.status = 'active' order by h.slot_id`)).rows as Array<{ id: string, slot_id: string, quantity: number }>
  for (const h of held) {
    await tx.execute(sql`update slot set held = greatest(0, held - ${h.quantity}), updated_at = now() where id = ${h.slot_id}::uuid`)
    await tx.execute(sql`update hold set status = 'released', updated_at = now() where id = ${h.id}::uuid`)
  }
  await tx.update(stayOrder).set({ status: 'ended', endedReason: reason }).where(and(eq(stayOrder.id, orderId), eq(stayOrder.status, 'awaiting_payment')))
}

/**
 * Paystack's checkout for an order: its own total, never the request's
 * (D35), while its places are held. A second tap reopens the same checkout.
 * The booking's organiser is the payer, so the receipt goes to the contact on
 * the booking whoever ordered. Nothing here marks anything paid.
 */
export async function startOrderCheckout(unit: Unit, stay: Stay, orderId: string, callbackUrl: string) {
  const db = getAdminDB()
  const config = useRuntimeConfig()
  const secretKey = String(config.paystackSecretKey || '')
  if (!secretKey) throw new BookingError(503, 'Paystack is not configured')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from booking where id = ${stay.b.id}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, stay.b.id)).limit(1)
    const [o] = await tx.select().from(stayOrder).where(and(eq(stayOrder.id, orderId), eq(stayOrder.bookingId, b!.id), eq(stayOrder.unitId, unit.id))).limit(1)
    if (!o) throw new BookingError(404, 'Order not found')
    const [{ now }] = (await tx.execute(sql`select now() as now`)).rows as Array<{ now: Date | string }>
    const at = new Date(now).getTime()
    if (o.status === 'paid') throw new BookingError(409, 'This order is paid.')
    if (o.status !== 'awaiting_payment' || o.holdUntil.getTime() <= at) throw new BookingError(409, 'The time to pay ran out, so this order was let go. Nothing was paid. Order it again.')
    if (cantOrder(b!)) throw new BookingError(409, cantOrder(b!)!)
    const [payer] = await tx.select().from(bookingPayer).where(and(eq(bookingPayer.bookingId, b!.id), eq(bookingPayer.number, 1))).limit(1)
    if (!payer) throw new BookingError(404, 'Payer not found')
    const payments = await tx.select().from(payment).where(eq(payment.bookingId, b!.id)).orderBy(desc(payment.createdAt))
    const mine = payments.filter(p => p.stayOrderId === o.id)
    if (mine.some(p => p.status === 'success')) throw new BookingError(409, 'This order is paid; I\'m sending it to your host.')
    const open = mine.find(p => p.status === 'initialized' && p.authorizationUrl && at - p.createdAt.getTime() < CHECKOUT_REUSE_MINUTES * 60_000)
    if (open) return { reference: open.reference, authorizationUrl: open.authorizationUrl!, amountPesewas: open.amountPesewas, reused: true }
    const attempt = nextAttempt(payer.id, payments)
    const reference = paymentReference(b!.code, 1, attempt)
    const [row] = await tx.insert(payment).values({ organizationId: b!.organizationId, bookingId: b!.id, payerId: payer.id, purpose: 'balance', attempt, reference, amountPesewas: o.totalPesewas, stayOrderId: o.id }).returning({ id: payment.id })
    const email = receiptEmail(b!.contactEmail, String(config.public.appContactEmail || process.env.NUXT_APP_CONTACT_EMAIL || ''), b!.code)
    if (!email) throw new BookingError(503, 'Checkout needs NUXT_APP_CONTACT_EMAIL for guests who gave no email')
    const res = await initializeCheckout({ amountPesewas: o.totalPesewas, email, reference, bookingCode: b!.code, callbackUrl }, secretKey)
    await tx.update(payment).set({ authorizationUrl: res.authorizationUrl }).where(eq(payment.id, row!.id))
    await logAuditEvent({ category: 'payment', action: 'payment.checkout_started', targetType: 'booking', targetId: b!.code, details: JSON.stringify({ reference, amountPesewas: o.totalPesewas, purpose: 'in_stay_order' }) })
    return { reference, authorizationUrl: res.authorizationUrl, amountPesewas: o.totalPesewas, reused: false }
  })
}

/** Back from Paystack: asks it about this booking's open order payments (at most every 20 seconds each) */
export async function checkOrderPayments(bookingId: string) {
  const open = await getAdminDB().select({ reference: payment.reference }).from(payment).where(and(eq(payment.bookingId, bookingId), eq(payment.status, 'initialized'), sql`${payment.stayOrderId} is not null`, sql`${payment.createdAt} > now() - interval '1 day'`)).orderBy(desc(payment.createdAt)).limit(3)
  for (const p of open) await queueVerify(p.reference)
}

/* ---------------------------------------------------------------- settling */

/**
 * A paid order joins the booking (D311), inside `settleCharge()`'s
 * transaction, which holds the booking's lock and has marked the payment
 * paid: its held places become booked (one that ran out needs its place
 * still free), each item becomes a line, and the booking's total and in-stay
 * part grow by it. An order that can't be kept changes nothing, and
 * `refundIfOwed()` gives the payment back in full.
 */
export async function settleOrderPayment(tx: Tx, b: BookingRow, pay: { id: string, stayOrderId: string, paidAt: Date }): Promise<{ note: string, code: string }> {
  const [o] = await tx.select().from(stayOrder).where(eq(stayOrder.id, pay.stayOrderId)).for('update')
  if (!o) return { note: 'in-stay order not found; not applied', code: b.code }
  // Paid at Paystack in time: still waiting, or let go before the notice came in
  const inTime = pay.paidAt.getTime() <= o.holdUntil.getTime()
  const open = inTime && (o.status === 'awaiting_payment' || (o.status === 'ended' && o.endedReason === 'unpaid'))
  if (!open || b.status !== 'paid') {
    if (o.status === 'awaiting_payment') await letGo(tx, o.id, b.status === 'paid' ? 'unpaid' : 'booking_ended')
    return { note: `in-stay order ${o.status}; not applied`, code: b.code }
  }
  const items = await tx.select().from(stayOrderItem).where(eq(stayOrderItem.orderId, o.id)).orderBy(asc(stayOrderItem.createdAt), asc(stayOrderItem.id))
  const holds = (await tx.execute(sql`select h.id, h.slot_id, h.quantity, h.status, h.stay_order_item_id as item, (h.status = 'active' and h.expires_at > now()) as live from hold h join stay_order_item i on i.id = h.stay_order_item_id where i.order_id = ${o.id}::uuid and h.status in ('active', 'expired', 'released')`)).rows as Array<{ id: string, slot_id: string, quantity: number, status: string, item: string, live: boolean }>
  const slotIds = [...new Set(holds.map(h => h.slot_id))].sort()
  if (slotIds.length) await tx.execute(sql`select id from slot where id in (${sql.join(slotIds.map(i => sql`${i}::uuid`), sql`, `)}) order by id for update`)
  // Every hold that ran out on a slot needs room there together
  const late = new Map<string, number>()
  for (const h of holds.filter(x => !x.live)) late.set(h.slot_id, (late.get(h.slot_id) ?? 0) + h.quantity)
  for (const [slotId, quantity] of late) {
    if (await freePlaces(tx, slotId) < quantity) {
      if (o.status === 'awaiting_payment') await letGo(tx, o.id, 'full')
      else await tx.update(stayOrder).set({ endedReason: 'full' }).where(eq(stayOrder.id, o.id))
      return { note: 'in-stay order places gone; not applied', code: b.code }
    }
  }
  for (const h of holds) {
    await tx.execute(sql`update slot set booked = booked + ${h.quantity}, held = greatest(0, held - ${h.status === 'active' ? h.quantity : 0}), updated_at = now() where id = ${h.slot_id}::uuid`)
    await tx.execute(sql`update hold set status = 'converted', updated_at = now() where id = ${h.id}::uuid`)
  }
  const [{ next }] = (await tx.execute(sql`select coalesce(max(sort_order), 0)::int + 1 as next from booking_line where booking_id = ${b.id}::uuid`)).rows as Array<{ next: number }>
  for (const [n, i] of items.entries()) {
    const [line] = await tx.insert(bookingLine).values({
      organizationId: b.organizationId, bookingId: b.id, productId: i.productId, supplierOrganizationId: i.supplierOrganizationId, productSlug: i.productSlug, label: i.label, priceBasis: i.priceBasis, bookingMode: 'instant',
      sortOrder: Number(next) + n, day: Math.round((Date.parse(i.onDate) - Date.parse(b.onDate)) / 86_400_000), onDate: i.onDate, startTime: i.startTime, units: i.units, unitLabel: i.unitLabel, unitPricePesewas: i.unitPricePesewas, amountPesewas: i.amountPesewas,
      status: 'accepted', refundTiers: i.refundTiers, unitNetPesewas: i.unitNetPesewas, partnerTerms: i.partnerTerms, stayOrderId: o.id
    }).returning({ id: bookingLine.id })
    await tx.update(stayOrderItem).set({ status: 'new', bookingLineId: line!.id }).where(eq(stayOrderItem.id, i.id))
    await tx.execute(sql`update hold set booking_line_id = ${line!.id}::uuid where stay_order_item_id = ${i.id}::uuid and status = 'converted'`)
  }
  await tx.update(stayOrder).set({ status: 'paid', endedReason: null, paidAt: pay.paidAt, appliedPaymentId: pay.id }).where(eq(stayOrder.id, o.id))
  await tx.update(booking).set({ totalPesewas: (b.totalPesewas ?? 0) + o.totalPesewas, inStayPesewas: b.inStayPesewas + o.totalPesewas }).where(eq(booking.id, b.id))
  await refreshBookingTaxes(tx, b.id)
  return { note: 'in-stay order paid', code: b.code }
}

/** Whether a payment for an order must go back: the order wasn't kept with it, or another payment already paid it */
export async function orderPaymentRefund(db: Db | Tx, pay: { id: string, stayOrderId: string | null }): Promise<boolean> {
  if (!pay.stayOrderId) return false
  const [o] = await db.select({ status: stayOrder.status, applied: stayOrder.appliedPaymentId }).from(stayOrder).where(eq(stayOrder.id, pay.stayOrderId)).limit(1)
  return o?.status !== 'paid' || o.applied !== pay.id
}

/** Every minute: orders not paid in time, or whose booking ended, are let go */
export async function endOrders(): Promise<string[]> {
  const db = getAdminDB()
  const due = (await db.execute(sql`select o.id, o.booking_id, b.code, b.status from stay_order o join booking b on b.id = o.booking_id where o.status = 'awaiting_payment' and (o.hold_until <= now() or b.status <> 'paid') limit 100`)).rows as Array<{ id: string, booking_id: string, code: string, status: string }>
  for (const d of due) {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select id from booking where id = ${d.booking_id}::uuid for update`)
      await letGo(tx, d.id, d.status === 'paid' ? 'unpaid' : 'booking_ended')
    })
  }
  return due.map(d => `${d.code} let go`)
}

/* ----------------------------------------------------------------- telling */

interface PaidOrder { id: string, organization_id: string, code: string, unit: string, slug: string, host: string }
const orderWhat = async (orderId: string) => (await getAdminDB().select().from(stayOrderItem).where(eq(stayOrderItem.orderId, orderId)).orderBy(asc(stayOrderItem.onDate), asc(stayOrderItem.startTime)))
const when = (date: string, time: string, now: Date) => `${date === today(now) ? 'today' : date === addDaysIso(today(now), 1) ? 'tomorrow' : new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}${time ? ` ${time}` : ''}`

/**
 * Tells the host's phones about each paid order, once (D312, D149's push):
 * claimed before it is sent. The flat, what and when; never the guest's name
 * or note. Held by the outbox like every message (D88). A phone the push
 * service says is gone, or whose person left the host, is ended.
 */
export async function tellHostOrders(now = new Date()): Promise<string[]> {
  const db = getAdminDB()
  const told: string[] = []
  const orders = (await db.execute(sql`
    update stay_order o set notified_at = now() from booking b, stay_unit u, organization h
    where o.status = 'paid' and o.notified_at is null and b.id = o.booking_id and u.id = o.unit_id and h.id = o.organization_id
    returning o.id, o.organization_id, b.code, u.label as unit, h.slug, h.name as host`)).rows as unknown as PaidOrder[]
  for (const o of orders) {
    const items = await orderWhat(o.id)
    const phones = await db.select({ id: hostPush.id, endpoint: hostPush.endpoint, p256dh: hostPush.p256dh, auth: hostPush.auth, email: userTable.email, role: userTable.role, member: member.id }).from(hostPush)
      .innerJoin(userTable, eq(userTable.id, hostPush.userId)).leftJoin(member, and(eq(member.userId, hostPush.userId), eq(member.organizationId, hostPush.organizationId)))
      .where(and(eq(hostPush.organizationId, o.organization_id), isNull(hostPush.endedAt)))
    const count: Record<string, number> = {}
    for (const p of phones) {
      const left = !p.member && p.role !== 'sys-admin'
      const res = left ? { status: 'gone' as const } : await sendPush(p, { title: `New order for ${o.unit}`, body: `${items.map(i => `${forPeople(i.label, i.priceBasis, i.people)}, ${when(i.onDate, i.startTime, now)}`).join('; ').slice(0, 200)}. Paid.`, url: `/host/${o.slug}`, tag: `order-${o.id}` }, { email: p.email, phone: null })
      count[res.status] = (count[res.status] ?? 0) + 1
      if (res.status === 'gone') await db.update(hostPush).set({ endedAt: now, endedWhy: left ? 'left' : 'gone', endpoint: '', p256dh: '', auth: '' }).where(eq(hostPush.id, p.id))
    }
    await logAuditEvent({ category: 'messages', action: 'push_in_stay_order', targetType: 'booking', targetId: o.code, status: count.failed ? 'failure' : 'success', details: JSON.stringify({ phones: phones.length, ...count }) })
    told.push(`${o.code}: ${phones.length} phones`)
  }
  return told
}

/** An order nobody has seen in time is emailed to the host's owners and admins, once (D312), through the outbox */
export async function tellLateOrders(now = new Date()): Promise<string[]> {
  const db = getAdminDB()
  const open = (await db.execute(sql`
    select o.id, o.organization_id, o.paid_at, b.code, u.label as unit, h.slug, h.name as host from stay_order o join booking b on b.id = o.booking_id join stay_unit u on u.id = o.unit_id join organization h on h.id = o.organization_id
    where o.status = 'paid' and o.late_told_at is null and o.paid_at < now() and exists (select 1 from stay_order_item i where i.order_id = o.id and i.status = 'new') limit 50`)).rows as unknown as Array<PaidOrder & { paid_at: Date | string }>
  const told: string[] = []
  const s = receiptSettings()
  for (const o of open) {
    const { unseenMinutes } = await rulesNow(IN_STAY_RULES, o.organization_id)
    if (new Date(o.paid_at).getTime() + unseenMinutes * 60_000 > now.getTime()) continue
    const [claimed] = (await db.execute(sql`update stay_order set late_told_at = now() where id = ${o.id}::uuid and late_told_at is null returning id`)).rows
    if (!claimed) continue
    const items = await orderWhat(o.id)
    const emails = (await db.select({ email: userTable.email }).from(member).innerJoin(userTable, eq(userTable.id, member.userId)).where(and(eq(member.organizationId, o.organization_id), inArray(member.role, ['owner', 'admin'])))).map(e => e.email).filter(Boolean)
    let result = emails.length ? 'not_configured' : 'no_address'
    if (emails.length && !s.missing.length) {
      const res = await resendInstance.emails.send({ from: `${s.appName} <${s.from}>`, to: emails, subject: `Not seen yet: an order for ${o.unit} (${o.code})`, text: [`A guest in ${o.unit} paid for an order ${unseenMinutes} minutes ago, and nobody has tapped "I've seen it".`, '', ...items.filter(i => i.status === 'new').map(i => `- ${forPeople(i.label, i.priceBasis, i.people)}, ${when(i.onDate, i.startTime, now)}`), '', `Open Today: ${s.base}/host/${o.slug}`, '', 'Each order is emailed once.', s.appName].join('\n') }, { idempotencyKey: `in-stay-late-${o.id}` })
        .catch((err: Error) => ({ data: null, error: { name: 'thrown', message: err.message } }))
      result = res.error ? `failed: ${safeSubject(String(res.error.message)).slice(0, 80)}` : res.data?.id === 'outbox' ? 'held' : 'sent'
    }
    await logAuditEvent({ category: 'messages', action: 'in_stay_order_late', targetType: 'booking', targetId: o.code, status: result.startsWith('failed') ? 'failure' : 'success', details: JSON.stringify({ email: result }) })
    told.push(`${o.code} not seen: ${result}`)
  }
  return told
}

type PartnerLine = { id: string, label: string, on_date: string, start_time: string, unit_label: string | null, units: number, code: string, partner_id: string, slug: string, host: string }
/** One email to a partner's owners and admins and one SMS, with no guest details */
async function tellPartner(r: PartnerLine, m: { key: string, action: string, subject: string, body: string[], sms: string }) {
  const db = getAdminDB()
  const s = receiptSettings()
  const result: Record<string, string> = {}
  const emails = (await db.select({ email: userTable.email }).from(member).innerJoin(userTable, eq(userTable.id, member.userId)).where(and(eq(member.organizationId, r.partner_id), inArray(member.role, ['owner', 'admin'])))).map(e => e.email).filter(Boolean)
  if (!emails.length) result.email = 'no_address'
  else if (s.missing.length) result.email = 'not_configured'
  else {
    const res = await resendInstance.emails.send({ from: `${s.appName} <${s.from}>`, to: emails, subject: m.subject, text: [...m.body, '', `Your trips: ${s.base}/admin/${r.slug}/partner/trips`, s.appName].join('\n') }, { idempotencyKey: `${m.key}-${r.id}` })
      .catch((err: Error) => ({ data: null, error: { name: 'thrown', message: err.message } }))
    result.email = res.error ? `failed: ${safeSubject(String(res.error.message)).slice(0, 80)}` : res.data?.id === 'outbox' ? 'held' : 'sent'
  }
  const [profile] = await db.select({ phone: partnerProfile.whatsappContact }).from(partnerProfile).where(eq(partnerProfile.organizationId, r.partner_id)).limit(1)
  result.sms = profile?.phone ? (await sendSms(profile.phone, gsmText(m.sms), `In-stay order for ${r.code}`)).status : 'no_address'
  await logAuditEvent({ category: 'messages', action: m.action, targetType: 'booking', targetId: r.code, status: Object.values(result).some(v => ['sent', 'held', 'unclear'].includes(v)) ? 'success' : 'failure', details: JSON.stringify({ line: r.id, ...result }) })
}
const whatOf = (r: PartnerLine, now: Date) => `${r.label} (${r.unit_label ?? r.units}), ${when(r.on_date, r.start_time.slice(0, 5), now)}`

/** A partner is told, once, of what a guest ordered from it (D311, D168's way) */
export async function tellPartnerOrders(now = new Date()): Promise<string[]> {
  const rows = (await getAdminDB().execute(sql`
    update booking_line l set partner_notified_at = now() from booking b, organization p, organization h
    where l.stay_order_id is not null and l.status = 'accepted' and l.partner_notified_at is null and l.supplier_organization_id <> l.organization_id and b.id = l.booking_id and p.id = l.supplier_organization_id and h.id = l.organization_id
    returning l.id, l.label, l.on_date::text as on_date, l.start_time, l.units, l.unit_label, b.code, p.id as partner_id, p.slug, h.name as host`)).rows as unknown as PartnerLine[]
  for (const r of rows) await tellPartner(r, { key: 'in-stay-partner', action: 'partner.in_stay_told', subject: `Booked and paid: ${r.label} (${r.code})`, body: [`A guest staying at ${r.host} has booked and paid for ${whatOf(r, now)}.`, '', `Booking ${r.code}. There is nothing to answer: it is confirmed.`], sms: `Booked and paid: ${whatOf(r, now)}. ${r.code}, a guest at ${r.host}. Nothing to answer.` })
  return rows.map(r => `${r.code} ${r.label}`)
}

/** A partner who was told to come is told not to, when the host said no to it (D313) */
export async function tellPartnerRefused(lineId: string, now = new Date()) {
  const [r] = (await getAdminDB().execute(sql`
    select l.id, l.label, l.on_date::text as on_date, l.start_time, l.units, l.unit_label, b.code, p.id as partner_id, p.slug, h.name as host
    from booking_line l join booking b on b.id = l.booking_id join organization p on p.id = l.supplier_organization_id join organization h on h.id = l.organization_id
    where l.id = ${lineId}::uuid and l.status = 'declined' and l.partner_notified_at is not null and l.supplier_organization_id <> l.organization_id`)).rows as unknown as PartnerLine[]
  if (r) await tellPartner(r, { key: 'in-stay-partner-off', action: 'partner.in_stay_off', subject: `Not needed: ${r.label} (${r.code})`, body: [`${r.host} has called off ${whatOf(r, now)}. Please don't go.`, '', `Booking ${r.code}. The guest is being refunded for it.`], sms: `Not needed: ${whatOf(r, now)}. ${r.code}, called off by ${r.host}. Please don't go.` })
}
