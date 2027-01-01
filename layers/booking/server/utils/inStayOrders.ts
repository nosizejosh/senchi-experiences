/**
 * In-stay orders (#66, D309 to D312): the menu, placing and paying for an
 * order, putting it on the booking once Paystack's own record agrees, and
 * telling the host and the partner who supplies it. docs/code/62-in-stay.md
 *
 * Money: the server prices every item with the quote engine (D35, D39). An
 * order is paid by itself: its payment points at it (`payment.stay_order_id`)
 * and is never the trip's own money (`booking.in_stay_pesewas`). It joins the
 * booking only in `settleOrderPayment()`, called from `settleCharge()` or,
 * with a gift card, from `payOrderWithGiftCard()` (#724, D337). On a stay a
 * company pays for on credit (#723, D336) nothing is paid: the order joins the
 * booking as it is placed and is part of what the company owes.
 */
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm'
import { booking, bookingLine, bookingPayer, hold, hostPush, member, organization, partnerProfile, partnership, payment, product, scheduleException, scheduleRule, stayOrder, stayOrderItem, stayTap, stayUnit, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { sendToPhone } from '~~/server/utils/messageLog'
import { sendPush } from '~~/server/utils/push'
import { bookingModeNow } from '../../../catalogue/server/utils/instantPause'
import { partnerSide } from '../../../catalogue/server/utils/planQuote'
import { ownTerms } from '../../../catalogue/shared/utils/cancellation'
import { addDaysIso, quoteDay, type PriceBasis } from '../../../catalogue/shared/utils/quote'
import { slotsFor } from '../../../catalogue/shared/utils/slots'
import { rideKey, vehicleOf } from '../../../catalogue/shared/utils/vehicles'
import { initializeCheckout } from '../../../payments/server/utils/paystack'
import { nextAttempt, paymentReference, receiptEmail } from '../../shared/utils/payments'
import { receiptSettings } from '../../shared/utils/receipt'
import { asksPeople, CHANGE_WHY, countOf, forPeople, guestChange, guestItemWords, isUnitCode, lastFour, MENU_GROUPS, menuGroup, offeredTimes, saidLabel, stayingOn, stayWindow, type CantReason, type ItemStatus, type MenuGroup, type OfferedTime, type OfferSlot } from '../../shared/utils/inStay'
import { IN_STAY_RULES, type InStayRules } from '../../shared/utils/inStayRules'
import { creditLeft } from '../../shared/utils/credit'
import { cardPays, normaliseGiftCode, SPEND_MESSAGE, spendRefusal } from '../../shared/utils/codes'
import { ghanaToday } from '../../shared/utils/cancel'
import { checkBookingToken, requestHash } from './bookingLink'
import { refreshBookingTaxes } from './bookingTaxes'
import { getCodeSettings } from './codeSettings'
import { creditOwed } from './credit'
import { lockCard, moveBalance } from './giftCardLedger'
import { checkStayPass, passBooking, stayPass } from './inStayPass'
import { queueReceipt } from './receipts'
import { queueVerify } from './paymentJobs'
import { CHECKOUT_REUSE_MINUTES } from './startCheckout'
import { mayHaveHeard } from './heard'
import { emailOnce, needsCallBy, oneEmail, ownerEmails, phoneOnce, raiseUntold } from './sendOnce'
import { BookingError } from './submitBooking'
import { settleStayOver } from './transferBack'
import { receivedFor } from './transfers'
import { brandSignOff } from '../../../themes/shared/utils/siteBrand'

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

/** Opens the menu for a phone (D309): with the booking's own link, or its code and the last four digits of the phone that booked */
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

/** A booking that can place a new order: paid in full, or on a company's credit and going ahead. One already paid for goes on while the booking does (`stands()` in inStayHost.ts, #846) */
export const ordersOpen = (b: { status: string, onCreditAt: Date | string | null }) => b.status === 'paid' || (!!b.onCreditAt && ['confirmed', 'balance_due'].includes(b.status))

/** Why this booking can't order just now; null when it can */
const cantOrder = (b: BookingRow) => ordersOpen(b) ? null : 'The rest of your stay is still to pay. Pay it on your booking\'s page first, or ask a person.'

const COMPANY_FULL = 'Your company\'s bill for this stay can\'t take that. Order less, or ask a person.'
/** What the orders on a company's bill come to for this stay, with what the host's rules still allow (#723, D336) */
async function creditRoom(db: Db | Tx, bookingId: string, maxPesewas: number): Promise<number> {
  const [r] = (await db.execute(sql`select coalesce(sum(i.amount_pesewas), 0)::int as n from stay_order_item i join stay_order o on o.id = i.order_id where o.booking_id = ${bookingId}::uuid and o.on_credit and o.status = 'paid' and i.status <> 'cant'`)).rows as Array<{ n: number }>
  return Math.max(0, maxPesewas - Number(r!.n))
}
/**
 * Whether an order fits on the company's bill (#723, D336), under its lock
 * and the booking's: inside the host's most for one stay, and inside the
 * company's credit left (D254), with terms still granted and nothing overdue.
 */
async function mustFitCredit(tx: Tx, b: BookingRow, amountPesewas: number, maxPesewas: number) {
  if (amountPesewas > await creditRoom(tx, b.id, maxPesewas)) throw new BookingError(409, COMPANY_FULL)
  const [a] = (await tx.execute(sql`select active, credit_limit_pesewas from corporate_account where id = ${b.corporateAccountId}::uuid for update`)).rows as Array<{ active: boolean, credit_limit_pesewas: number | null }>
  const owed = await creditOwed(tx, b.corporateAccountId!)
  if (!a?.active || !a.credit_limit_pesewas || owed.overdue || amountPesewas > creditLeft(a.credit_limit_pesewas, owed.owedPesewas)) throw new BookingError(409, COMPANY_FULL)
}

/* --------------------------------------------------------------- the menu */

/**
 * What is on the menu. A paused partner's things ask the partner first (D450),
 * and nothing here can ask, so they are off it until the pause is lifted, as a
 * product sold on request is (#1232, D523). `ordered`: for a thing ordered
 * already, which a pause leaves as it was made.
 */
async function menuRows(db: Db | Tx, organizationId: string, slugs?: string[], ordered = false) {
  return db.select({ p: product, supplier: organization.name, rateBasis: partnership.rateBasis, agreementCommission: partnership.commissionPercent, agreementScale: partnership.cancellationScale })
    .from(product).innerJoin(organization, eq(organization.id, product.supplierOrganizationId)).leftJoin(partnership, eq(partnership.id, product.partnershipId))
    .where(and(eq(product.organizationId, organizationId), eq(product.status, 'published'), inArray(product.inStay, ['also', 'only']), ordered ? eq(product.bookingMode, 'instant') : sql`${bookingModeNow} = 'instant'`, eq(product.airportPickup, false), eq(product.tripPriced, false), sql`${product.guestPricePesewas} > 0`, slugs ? inArray(product.slug, slugs) : undefined))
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

/** What one of it is called: a car, a minibus (#1012, D419), or a group */
const unitOf = (p: MenuRow['p']) => p.priceBasis === 'car' ? vehicleOf(p.vehicle) : { one: 'group', many: 'groups' }
/** One thing's price for so many people, from the quote engine (D39): units, unit price and amount */
function priceOf(r: MenuRow, people: number, date: string) {
  const [line] = quoteDay([{ product: r.p.slug, label: r.p.name, kind: r.p.kind, priceBasis: r.p.priceBasis as PriceBasis, guestPricePesewas: r.p.guestPricePesewas, minGuests: r.p.minGuests, maxGuests: r.p.maxGuests, bookingMode: 'instant', rules: [], exceptions: [] }], { date, guests: people, depositPercent: 100 }).lines
  return line && line.units && line.unitPricePesewas && line.amountPesewas ? { units: line.units, unitLabel: line.unitLabel, unitPricePesewas: line.unitPricePesewas, amountPesewas: line.amountPesewas } : null
}
/** People a thing is for: what the guest says (#1012, D419); everyone staying for one price whoever comes, where nothing asks */
const peopleFor = (r: MenuRow, said: number, b: BookingRow) => asksPeople(r.p) ? said : b.guests
/** How few and how many it can be ordered for. A car or a group's thing takes more by taking another, up to the host's rule; one can always be filled, and so can as many of a ride's others as its biggest takes */
function peopleLimits(r: MenuRow, rules: InStayRules, menu: MenuRow[]): { min: number, max: number } {
  const ride = r.p.ride ? rideKey(r.p.ride) : null
  const biggest = Math.max(r.p.maxGuests ?? 0, ...menu.filter(x => ride && x.p.ride && rideKey(x.p.ride) === ride).map(x => x.p.maxGuests ?? 0))
  return r.p.priceBasis === 'per_person'
    ? { min: r.p.minGuests, max: Math.max(r.p.minGuests, Math.min(rules.maxPeople, r.p.maxGuests ?? rules.maxPeople)) }
    : { min: 1, max: Math.max(rules.maxPeople, biggest) }
}

export interface MenuItem {
  product: string, name: string, line: string | null, by: string | null, group: MenuGroup
  basis: string
  /** The ride it is one vehicle for, with the host's others (#1012, D419) */
  ride: string | null
  /** What one of it is called */
  unit: { one: string, many: string }
  /** The guest says how many people it's for (#1012, D419) */
  asks: boolean
  /** People one car or group takes; null for a price a person, or one price whoever comes */
  seats: number | null
  /** A person's, one car's or one group's price */
  unitPricePesewas: number, unitWords: string, minPeople: number, maxPeople: number
  noticeHours: number, times: OfferedTime[], why: 'too_late' | 'full' | 'closed' | null
}

export async function stayMenu(unit: Unit, stay: Stay, now = new Date()) {
  const db = getAdminDB()
  const rules = await rulesNow(IN_STAY_RULES, unit.organizationId)
  const rows = await menuRows(db, unit.organizationId)
  const slots = await slotsOf(db, rows, today(now), stay.until)
  const items: MenuItem[] = []
  for (const r of rows) {
    const asks = asksPeople(r.p)
    const { min, max } = peopleLimits(r, rules, rows)
    // The fewest it can be for: a time with room for one car is offered, whoever is staying
    const one = priceOf(r, peopleFor(r, min, stay.b), today(now))
    if (!one) continue
    const seats = asks && r.p.priceBasis !== 'per_person' ? r.p.maxGuests : null
    const all = slots.get(r.p.id) ?? []
    const { times, why } = offeredTimes(all, { kind: r.p.kind, noticeHours: r.p.noticeHours, need: one.units, stay, checkoutHour: rules.checkoutHour, now })
    items.push({
      product: r.p.slug, name: r.p.name, line: r.p.description, by: r.p.supplierOrganizationId === unit.organizationId ? null : r.supplier, group: menuGroup(r.p.kind, all.map(s => s.time)),
      basis: r.p.priceBasis as string, ride: seats ? r.p.ride : null, unit: { one: unitOf(r.p).one, many: unitOf(r.p).many }, asks, seats, unitPricePesewas: asks ? one.unitPricePesewas : one.amountPesewas,
      unitWords: seats ? `${r.p.priceBasis === 'car' ? `a ${unitOf(r.p).one}, ` : ''}for up to ${seats}` : asks ? 'a person' : '',
      minPeople: min, maxPeople: max, noticeHours: r.p.noticeHours, times, why
    })
  }
  items.sort((a, b) => MENU_GROUPS.indexOf(a.group) - MENU_GROUPS.indexOf(b.group) || a.name.localeCompare(b.name))
  return {
    unit: unit.label, host: unit.hostName, firstName: stay.b.contactName.split(' ')[0] ?? '', guests: stay.b.guests, today: today(now), until: stay.until, theme: stay.b.themeSlug,
    cant: cantOrder(stay.b) ?? (stay.b.onCreditAt && !rules.creditMaxPesewas ? 'Your company is paying for this stay, so ask a person to add something.' : null),
    /** A company pays for this stay on credit (#723): orders go on its bill, up to this much more */
    /** Whether guests change their own orders here now (#724, D338) */
    guestChanges: rules.guestChanges === 'on',
    onCompany: stay.b.onCreditAt ? { roomPesewas: await creditRoom(db, stay.b.id, rules.creditMaxPesewas) } : null,
    /** A gift card can pay for an order (#724): while cards are sold, or any still holds money */
    giftCards: !stay.b.onCreditAt && await cardsInUse(db),
    items, orders: await ordersOf(stay.b.id, unit.id, now)
  }
}

/** Whether paying by gift card is worth offering, as on the booking page (D170) */
async function cardsInUse(db: Db) {
  if ((await getCodeSettings()).settings.giftCards.selling) return true
  return ((await db.execute(sql`select exists (select 1 from gift_card where status = 'active' and balance_pesewas > 0) as any`)).rows[0] as { any: boolean }).any
}

/* ----------------------------------------------- the guest's own orders */

export interface GuestOrder {
  id: string, status: string, endedReason: string | null, totalPesewas: number, holdUntil: string | null, paying: boolean
  /** Paid, but not kept: all of it goes back (D310) */
  moneyBack: boolean
  /** On the company's bill (#723): nothing was paid */
  onCredit: boolean
  items: Array<{ id: string, product: string, units: number, label: string, date: string, time: string, amountPesewas: number, status: ItemStatus, refundSent: boolean, title: string, line: string | null, askPerson: boolean, /** They cancelled it themselves (#724) */ cancelled: boolean, /** Until when they may move or cancel it, or why not */ change: { until: string } | { why: string } }>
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
    onCredit: o.onCredit,
    moneyBack: o.status === 'ended' && pays.some(p => p.order === o.id && p.status === 'success'),
    items: items.filter(i => i.orderId === o.id).map((i) => {
      const status = i.status as ItemStatus
      // Told afresh after a move, so an order isn't late the moment it is moved (#724)
      const words = guestItemWords({ status, statusAt: i.statusAt?.toISOString() ?? null, paidAt: (i.movedAt ?? o.paidAt)?.toISOString() ?? null, cantReason: i.cantReason as CantReason | null, refundSent: !!i.refundId, amount: cedis(i.amountPesewas), onCredit: o.onCredit, guestCancelled: !!i.guestCancelledAt, moved: !!i.movedAt, stayMoved: !!i.stayMovedAt }, { host: who.get(i.id) ?? 'your host', unseenMinutes, now, ended })
      const change = ended || o.status !== 'paid' ? { why: 'going' as const } : guestChange({ status, date: i.onDate, time: i.startTime, partner: i.supplierOrganizationId !== i.organizationId, partnerTerms: i.partnerTerms }, { changeHours: o.changeHours, now })
      return { id: i.id, product: i.productSlug, units: i.units, label: forPeople(i), date: i.onDate, time: i.startTime, amountPesewas: i.amountPesewas, status, refundSent: !!i.refundId, cancelled: !!i.guestCancelledAt, change: 'why' in change ? { why: CHANGE_WHY[change.why] } : change, ...words }
    })
  }))
}

/** For the booking's own page (D310): its orders, and while it is staying in a flat whose card is on, that flat's menu */
export async function bookingInStay(b: BookingRow, now = new Date()) {
  const orders = await ordersOf(b.id, undefined, now)
  if (!ordersOpen(b)) return { orders, menus: [] }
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
 * Places an order (D310): each thing priced and checked again by the server,
 * its places held under the slots' locks for the time to pay, and an earlier
 * order of this booking still waiting to be paid let go. Nothing is on the
 * booking yet. The same key again gives the same order. On a company's credit
 * (#723, D336) there is nothing to pay, so the order joins the booking here.
 */
export async function placeOrder(unit: Unit, stay: Stay, input: OrderInput, now = new Date()): Promise<{ id: string, created: boolean, onCredit: boolean }> {
  const db = getAdminDB()
  const hash = requestHash({ unit: unit.id, booking: stay.b.id, items: input.items, note: input.note ?? '' })
  const replay = (o: { id: string, requestHash: string, bookingId: string, onCredit: boolean }) => {
    if (o.bookingId !== stay.b.id || o.requestHash !== hash) throw new BookingError(409, 'That order was already sent with different things. Start it again.')
    return { id: o.id, created: false, onCredit: o.onCredit }
  }
  const [had] = await db.select().from(stayOrder).where(eq(stayOrder.idempotencyKey, input.idempotencyKey)).limit(1)
  if (had) return replay(had)
  const cant = cantOrder(stay.b)
  if (cant) throw new BookingError(409, cant)
  const rules = await rulesNow(IN_STAY_RULES, unit.organizationId)
  const rows = await menuRows(db, unit.organizationId)
  const slots = await slotsOf(db, rows.filter(r => input.items.some(i => i.product === r.p.slug)), today(now), stay.until)
  const priced = input.items.map((i) => {
    const r = rows.find(x => x.p.slug === i.product)
    if (!r) throw new BookingError(409, 'Something in your order isn\'t on the menu any more. Look again.', { menuChanged: true })
    const people = peopleFor(r, i.people, stay.b)
    const { min, max } = peopleLimits(r, rules, rows)
    if (asksPeople(r.p) && (people < min || people > max)) throw new BookingError(400, `${r.p.name} can't be ordered for ${people}.`)
    const price = priceOf(r, people, i.date)
    if (!price) throw new BookingError(409, `${r.p.name} has no price just now. Ask a person.`)
    const { times } = offeredTimes(slots.get(r.p.id) ?? [], { kind: r.p.kind, noticeHours: r.p.noticeHours, need: price.units, stay, checkoutHour: rules.checkoutHour, now })
    if (!times.some(t => t.date === i.date && t.time === i.time)) throw new BookingError(409, `${r.p.name} can't be ordered for that time any more. Pick another.`, { menuChanged: true })
    return { r, i, people, price, scheduled: (slots.get(r.p.id) ?? []).some(s => s.free < NO_LIMIT) }
  })
  const total = priced.reduce((n, x) => n + x.price.amountPesewas, 0)
  if (total !== input.expectedTotalPesewas) throw new BookingError(409, `The price is now ${cedis(total)}. Look again before you pay.`, { menuChanged: true, totalPesewas: total })
  for (const x of priced) if (x.scheduled) await makeSlots(x.r.p, x.i.date)
  const placed = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from booking where id = ${stay.b.id}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, stay.b.id)).limit(1)
    if (cantOrder(b!)) throw new BookingError(409, cantOrder(b!)!)
    // Two taps at once: the first made it, under the lock
    const [twin] = await tx.select().from(stayOrder).where(eq(stayOrder.idempotencyKey, input.idempotencyKey)).limit(1)
    if (twin) return { ...replay(twin), reopened: false, code: b!.code, amount: total }
    const onCredit = !!b!.onCreditAt
    // The guest saw who pays; if that changed since, they look again
    if (onCredit !== !!stay.b.onCreditAt) throw new BookingError(409, 'Who pays for this stay changed since you opened the menu. Look again.', { menuChanged: true })
    if (onCredit) await mustFitCredit(tx, b!, total, rules.creditMaxPesewas)
    const waiting = await tx.select({ id: stayOrder.id }).from(stayOrder).where(and(eq(stayOrder.bookingId, b!.id), eq(stayOrder.status, 'awaiting_payment')))
    for (const w of waiting) await letGo(tx, w.id, 'replaced')
    const [{ until }] = (await tx.execute(sql`select now() + make_interval(mins => ${rules.payMinutes}) as until`)).rows as Array<{ until: Date | string }>
    const holdUntil = new Date(until)
    const [o] = await tx.insert(stayOrder).values({ organizationId: unit.organizationId, bookingId: b!.id, unitId: unit.id, idempotencyKey: input.idempotencyKey, requestHash: hash, totalPesewas: total, note: input.note?.trim() || null, holdUntil, changeHours: rules.guestChanges === 'on' ? rules.changeHours : null }).returning()
    const needs: Array<{ itemId: string, productId: string, date: string, time: string, quantity: number, name: string }> = []
    for (const x of priced) {
      const p = x.r.p
      const side = partnerSide({ organizationId: p.organizationId, supplierOrganizationId: p.supplierOrganizationId, rateBasis: x.r.rateBasis, netRatePesewas: p.netRatePesewas, guestPricePesewas: p.guestPricePesewas, commissionPercent: p.commissionPercent, agreementCommission: x.r.agreementCommission, partnerCancellation: p.partnerCancellation, agreementScale: x.r.agreementScale })
      const [it] = await tx.insert(stayOrderItem).values({ organizationId: unit.organizationId, orderId: o!.id, bookingId: b!.id, productId: p.id, supplierOrganizationId: p.supplierOrganizationId, productSlug: p.slug, label: p.name, priceBasis: p.priceBasis, onDate: x.i.date, startTime: x.i.time, people: x.people, ...x.price, unitLabel: asksPeople(p) && p.priceBasis !== 'per_person' ? saidLabel(countOf(x.price.units, unitOf(p)), x.people) : x.price.unitLabel, unitNetPesewas: side.unitNetPesewas, partnerTerms: side.partnerTerms, refundTiers: ownTerms(p.partnerCancellation) }).returning({ id: stayOrderItem.id })
      if (x.scheduled) needs.push({ itemId: it!.id, productId: p.id, date: x.i.date, time: x.i.time, quantity: x.price.units, name: p.name })
    }
    await holdPlaces(tx, b!, stay.lineId, needs, holdUntil)
    if (!onCredit) return { id: o!.id, created: true, onCredit, reopened: false, code: b!.code, amount: total }
    await joinBooking(tx, b!, o!, { paidAt: now, appliedId: o!.id, onCredit })
    // Paid by bank already: the company owes something again, so the booking is no longer paid
    // …unless it had paid for something that came off since, which covers this
    const reopened = b!.status === 'paid' && await receivedFor(tx, b!.id) < b!.totalPesewas! + total
    if (reopened) await tx.update(booking).set({ status: 'confirmed' }).where(eq(booking.id, b!.id))
    return { id: o!.id, created: true, onCredit, reopened, code: b!.code, amount: total }
  })
  if (placed.onCredit && placed.created) {
    await trace({ action: 'booking.in_stay_on_credit', subject: { type: 'booking', id: placed.code }, facts: { order: placed.id, amountPesewas: placed.amount } })
    await settleStayOver(placed.code)
    if (placed.reopened) await trace({ action: 'booking.confirmed', subject: { type: 'booking', id: placed.code }, facts: { from: 'paid', by: 'in_stay_on_credit' } })
    await tellHostOrders(now, placed.id).catch(err => console.error('[in-stay] Could not tell the host:', String((err as Error).message).slice(0, 160)))
  }
  return { id: placed.id, created: placed.created, onCredit: placed.onCredit }
}

/** Whether a thing on the menu is offered at a time in this stay for so many units, its slot made if it wasn't yet (#724): for moving one already ordered. `withStay`: staff are moving the stay, which a partner's pause doesn't stop (#1232); a guest picks a new time only where the menu has one */
export async function offeredSlots(organizationId: string, stay: Stay, product: string, units: number, to: { date: string, time: string }, now: Date, withStay = false): Promise<{ offered: boolean, scheduled: boolean }> {
  const db = getAdminDB()
  const rules = await rulesNow(IN_STAY_RULES, organizationId)
  const rows = await menuRows(db, organizationId, [product], withStay)
  if (!rows.length) return { offered: false, scheduled: false }
  const slots = (await slotsOf(db, rows, today(now), stay.until)).get(rows[0]!.p.id) ?? []
  const { times } = offeredTimes(slots, { kind: rows[0]!.p.kind, noticeHours: rows[0]!.p.noticeHours, need: units, stay, checkoutHour: rules.checkoutHour, now })
  const offered = times.some(t => t.date === to.date && t.time === to.time)
  const scheduled = slots.some(s => s.free < NO_LIMIT)
  if (offered && scheduled) await makeSlots(rows[0]!.p, to.date)
  return { offered, scheduled }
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
    if (o.status !== 'awaiting_payment' || o.holdUntil.getTime() <= at) throw new BookingError(409, 'The time to pay ran out, so this order was let go. Nothing was paid. Order it again.', { ended: true })
    // Nothing is ever paid by the guest on a company's credit (#723)
    if (cantOrder(b!) || b!.onCreditAt) throw new BookingError(409, cantOrder(b!) ?? 'Your company is paying for this stay now. Order it again to put it on its bill.')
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
    await trace({ action: 'payment.checkout_started', subject: { type: 'booking', id: b!.code }, facts: { reference, amountPesewas: o.totalPesewas, purpose: 'in_stay_order' } })
    return { reference, authorizationUrl: res.authorizationUrl, amountPesewas: o.totalPesewas, reused: false }
  })
}

/**
 * Pays for an order with a gift card (#724, D337), under the locks on the
 * booking, the order and then the card. A card pays for all of an order or
 * none of it, so each thing in it goes back to one place if it can't be done.
 * The payment is a row like any other; the order joins the booking through
 * `settleOrderPayment()`, and when it can't, nothing here has happened.
 */
export async function payOrderWithGiftCard(unit: Unit, stay: Stay, orderId: string, typed: string) {
  const code = normaliseGiftCode(typed)
  if (!code) throw new BookingError(404, SPEND_MESSAGE.not_found)
  const paid = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select id from booking where id = ${stay.b.id}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, stay.b.id)).limit(1)
    const [o] = await tx.select().from(stayOrder).where(and(eq(stayOrder.id, orderId), eq(stayOrder.bookingId, b!.id), eq(stayOrder.unitId, unit.id))).for('update')
    if (!o) throw new BookingError(404, 'Order not found')
    const [{ now }] = (await tx.execute(sql`select now() as now`)).rows as Array<{ now: Date | string }>
    const at = new Date(now)
    if (o.status === 'paid') throw new BookingError(409, 'This order is paid.')
    if (o.status !== 'awaiting_payment' || o.holdUntil.getTime() <= at.getTime()) throw new BookingError(409, 'The time to pay ran out, so this order was let go. Nothing was paid. Order it again.', { ended: true })
    if (cantOrder(b!) || b!.onCreditAt) throw new BookingError(409, cantOrder(b!) ?? 'Your company is paying for this stay now. Order it again to put it on its bill.')
    const [payer] = await tx.select().from(bookingPayer).where(and(eq(bookingPayer.bookingId, b!.id), eq(bookingPayer.number, 1))).limit(1)
    if (!payer) throw new BookingError(404, 'Payer not found')
    const payments = await tx.select().from(payment).where(eq(payment.bookingId, b!.id))
    if (payments.some(p => p.stayOrderId === o.id && p.status === 'success')) throw new BookingError(409, 'This order is paid; I\'m sending it to your host.')
    const card = await lockCard(tx, { code })
    const no = spendRefusal(card ? { status: card.status, balancePesewas: card.balancePesewas, validUntil: card.validUntil, hostIds: card.hostIds ?? null } : null, b!.organizationId, ghanaToday(at))
    if (no) throw new BookingError(no === 'not_found' ? 404 : 409, SPEND_MESSAGE[no])
    if (cardPays(card!.balancePesewas, o.totalPesewas) < o.totalPesewas) throw new BookingError(409, `That card has ${cedis(card!.balancePesewas)} left and this order is ${cedis(o.totalPesewas)}. A card pays for all of an order, so order less or pay by MoMo or card.`)
    const attempt = nextAttempt(payer.id, payments)
    const reference = `${paymentReference(b!.code, 1, attempt)}-GC`
    const [row] = await tx.insert(payment).values({ organizationId: b!.organizationId, bookingId: b!.id, payerId: payer.id, purpose: 'balance', attempt, reference, amountPesewas: o.totalPesewas, stayOrderId: o.id, status: 'success', method: 'gift_card', giftCardId: card!.id, channel: 'gift_card', paidAt: at }).returning({ id: payment.id })
    const left = await moveBalance(tx, card!, { kind: 'spend', amountPesewas: -o.totalPesewas, bookingCode: b!.code, paymentId: row!.id, reason: 'in_stay_order' })
    const r = await settleOrderPayment(tx, b!, { id: row!.id, stayOrderId: o.id, paidAt: at })
    // Held until now, so this never happens; if it ever did, the whole payment is undone here rather than sent back
    if (r.note !== 'in-stay order paid') throw new BookingError(409, 'That filled up just now, so nothing was ordered or paid. Look again.', { menuChanged: true })
    return { id: row!.id, order: o.id, code: b!.code, reference, amount: o.totalPesewas, left, last4: card!.codeLast4 }
  })
  await trace({ action: 'gift_card.spent', subject: { type: 'booking', id: paid.code }, facts: { reference: paid.reference, amountPesewas: paid.amount, card: `****${paid.last4}`, inStay: true } })
  await tellHostOrders(new Date(), paid.order).catch(err => console.error('[in-stay] Could not tell the host:', String((err as Error).message).slice(0, 160)))
  await queueReceipt('payment', paid.id)
  return { paidPesewas: paid.amount, leftOnCardPesewas: paid.left }
}

/** Back from Paystack: asks it about this booking's open order payments (at most every 20 seconds each) */
export async function checkOrderPayments(bookingId: string) {
  const open = await getAdminDB().select({ reference: payment.reference }).from(payment).where(and(eq(payment.bookingId, bookingId), eq(payment.status, 'initialized'), sql`${payment.stayOrderId} is not null`, sql`${payment.createdAt} > now() - interval '1 day'`)).orderBy(desc(payment.createdAt)).limit(3)
  for (const p of open) await queueVerify(p.reference)
}

/* ---------------------------------------------------------------- settling */

/**
 * A paid order joins the booking (D310), inside `settleCharge()`'s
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
  await joinBooking(tx, b, o, { paidAt: pay.paidAt, appliedId: pay.id, onCredit: false })
  return { note: 'in-stay order paid', code: b.code }
}

/**
 * Puts an order on its booking, under the booking's lock: its places become
 * booked, each item a line, and the total grows by it. One the guest paid for
 * is kept apart in `in_stay_pesewas`; one on the company's credit isn't, so
 * everything that asks what the company owes counts it (#723, D336).
 */
async function joinBooking(tx: Tx, b: BookingRow, o: typeof stayOrder.$inferSelect, by: { paidAt: Date, appliedId: string, onCredit: boolean }) {
  const items = await tx.select().from(stayOrderItem).where(eq(stayOrderItem.orderId, o.id)).orderBy(asc(stayOrderItem.createdAt), asc(stayOrderItem.id))
  const holds = (await tx.execute(sql`select h.id, h.slot_id, h.quantity, h.status from hold h join stay_order_item i on i.id = h.stay_order_item_id where i.order_id = ${o.id}::uuid and h.status in ('active', 'expired', 'released') order by h.slot_id`)).rows as Array<{ id: string, slot_id: string, quantity: number, status: string }>
  for (const h of holds) {
    await tx.execute(sql`update slot set booked = booked + ${h.quantity}, held = greatest(0, held - ${h.status === 'active' ? h.quantity : 0}), updated_at = now() where id = ${h.slot_id}::uuid`)
    await tx.execute(sql`update hold set status = 'converted', updated_at = now() where id = ${h.id}::uuid`)
  }
  const [{ next }] = (await tx.execute(sql`select coalesce(max(sort_order), 0)::int + 1 as next from booking_line where booking_id = ${b.id}::uuid`)).rows as Array<{ next: number }>
  for (const [n, i] of items.entries()) {
    const [line] = await tx.insert(bookingLine).values({
      organizationId: b.organizationId, bookingId: b.id, productId: i.productId, supplierOrganizationId: i.supplierOrganizationId, productSlug: i.productSlug, label: i.label, priceBasis: i.priceBasis, bookingMode: 'instant',
      sortOrder: Number(next) + n, day: tripDay(b, i.onDate), onDate: i.onDate, startTime: i.startTime, units: i.units, unitLabel: i.unitLabel, unitPricePesewas: i.unitPricePesewas, amountPesewas: i.amountPesewas,
      status: 'accepted', refundTiers: i.refundTiers, unitNetPesewas: i.unitNetPesewas, partnerTerms: i.partnerTerms, stayOrderId: o.id
    }).returning({ id: bookingLine.id })
    await tx.update(stayOrderItem).set({ status: 'new', bookingLineId: line!.id }).where(eq(stayOrderItem.id, i.id))
    await tx.execute(sql`update hold set booking_line_id = ${line!.id}::uuid where stay_order_item_id = ${i.id}::uuid and status = 'converted'`)
  }
  await tx.update(stayOrder).set({ status: 'paid', endedReason: null, paidAt: by.paidAt, appliedPaymentId: by.appliedId, onCredit: by.onCredit }).where(eq(stayOrder.id, o.id))
  await tx.update(booking).set({ totalPesewas: (b.totalPesewas ?? 0) + o.totalPesewas, ...(by.onCredit ? {} : { inStayPesewas: b.inStayPesewas + o.totalPesewas }) }).where(eq(booking.id, b.id))
  await refreshBookingTaxes(tx, b.id)
}
const tripDay = (b: { onDate: string }, date: string) => Math.round((Date.parse(date) - Date.parse(b.onDate)) / 86_400_000)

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

/** An order of a stay that is off isn't made, and nobody is chased or called about it (#1007) */
const GOING_AHEAD = sql`b.status not in ('cancelled', 'refunded', 'expired')`

interface PaidOrder { id: string, organization_id: string, on_credit?: boolean, code: string, unit: string, slug: string, host: string }
const orderWhat = async (orderId: string) => (await getAdminDB().select().from(stayOrderItem).where(eq(stayOrderItem.orderId, orderId)).orderBy(asc(stayOrderItem.onDate), asc(stayOrderItem.startTime)))
const when = (date: string, time: string, now: Date) => `${date === today(now) ? 'today' : date === addDaysIso(today(now), 1) ? 'tomorrow' : new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}${time ? ` ${time}` : ''}`

/** One push to every phone of a host that asked for them, through the outbox (D88, D311). A phone the push service says is gone, or whose person left the host, is ended */
async function pushToHost(organizationId: string, m: { title: string, body: string, url: string, tag: string }, now: Date) {
  const db = getAdminDB()
  const phones = await db.select({ id: hostPush.id, endpoint: hostPush.endpoint, p256dh: hostPush.p256dh, auth: hostPush.auth, email: userTable.email, role: userTable.role, member: member.id }).from(hostPush)
    .innerJoin(userTable, eq(userTable.id, hostPush.userId)).leftJoin(member, and(eq(member.userId, hostPush.userId), eq(member.organizationId, hostPush.organizationId)))
    .where(and(eq(hostPush.organizationId, organizationId), isNull(hostPush.endedAt)))
  const count: Record<string, number> = {}
  for (const p of phones) {
    const left = !p.member && p.role !== 'sys-admin'
    const res = left ? { status: 'gone' as const } : await sendPush(p, m, { email: p.email, phone: null })
    count[res.status] = (count[res.status] ?? 0) + 1
    if (res.status === 'gone') await db.update(hostPush).set({ endedAt: now, endedWhy: left ? 'left' : 'gone', endpoint: '', p256dh: '', auth: '' }).where(eq(hostPush.id, p.id))
  }
  return { phones: phones.length, count }
}

/** A change of a thing ordered, as its partner and the host's phones are told of it (`stay_order_item.tell_partner`, `tell_host`, #1155) */
type ToldPartner = 'moved' | 'stay_moved' | 'off'
type ToldHost = 'moved' | 'cancelled' | 'stay_moved'
/** Which change a message is about: its time, to the millisecond it was written with */
const CHANGE = sql`floor(extract(epoch from i.changed_at) * 1000)::bigint::text`
/** Its messages' subject */
const THIS_CHANGE = sql`(i.id::text || ':' || coalesce(${CHANGE}, ''))`

/**
 * Writes what a change leaves to be said (#1155, D462), in the change's own
 * transaction and after its line has changed, so a stop anywhere later loses
 * nothing: `tellNow()` says it at once, and the minute's job whatever is left. The partner hears only if it may have heard of the order; one that
 * hasn't gets the order's own notice as it is now, or none. A newer change
 * takes the place of one nobody heard, and keeps the time the partner still
 * has it for; a person asked to call about that one needn't any more.
 */
export async function leaveToTell(tx: Tx, itemId: string, tell: { partner: ToldPartner, host: ToldHost | null, was: { onDate: string, startTime: string } }, now: Date) {
  await tx.execute(sql`
    update stay_order_item i set changed_at = ${now.toISOString()}::timestamptz, tell_host = ${tell.host}::text,
      tell_partner = case when l.supplier_organization_id <> l.organization_id and ${HEARD} then ${tell.partner}::text end,
      told_for = case when (i.tell_partner is not null and not ${mayHaveHeard(sql`l.id`, ['in_stay_moved'], THIS_CHANGE)}) or exists (select 1 from money_attention a where a.dedupe_key = 'untold:in_stay_moved:' || ${THIS_CHANGE} and a.status = 'open')
        then i.told_for else ${startOf(tell.was).toISOString()}::timestamptz end
    from booking_line l where l.id = i.booking_line_id and i.id = ${itemId}::uuid`)
  await tx.execute(sql`update money_attention set status = 'resolved', resolved_at = now() where status = 'open' and dedupe_key like ${`untold:in_stay_moved:${itemId}:%`}`)
}

/**
 * The host's phones hear that a guest moved or cancelled a thing (#724,
 * D338), or that it moved or went with the stay (#793, D366): the flat, what
 * and when, never who. Cleared once it has gone, as a new order is marked
 * (`tellHostOrders()`): a stop in between sends it again, and a phone shows
 * one. Refused by every phone's service, it is tried each minute for as long
 * as an order may go unseen; Today has it all along. `only`: the thing just
 * changed.
 */
export async function tellHostChanges(now = new Date(), only?: string): Promise<string[]> {
  const db = getAdminDB()
  return await db.transaction(async (alone) => {
    const [mine] = (await alone.execute(sql`select pg_try_advisory_xact_lock(hashtext('in_stay.push_changes')) as ok`)).rows as Array<{ ok: boolean }>
    if (!mine?.ok) return []
    const told: string[] = []
    const rows = (await db.execute(sql`
      select i.id, ${CHANGE} as change, i.tell_host as tell, ${GOING_AHEAD} as going, i.organization_id, u.label as unit, h.slug, b.code from stay_order_item i join stay_order o on o.id = i.order_id join stay_unit u on u.id = o.unit_id join organization h on h.id = i.organization_id join booking b on b.id = i.booking_id
      where i.tell_host is not null ${only ? sql`and i.id = ${only}::uuid` : sql``} order by i.changed_at limit 100`)).rows as Array<{ id: string, change: string, tell: ToldHost, going: boolean, organization_id: string, unit: string, slug: string, code: string }>
    for (const r of rows) {
      const [i] = await db.select().from(stayOrderItem).where(eq(stayOrderItem.id, r.id)).limit(1)
      const what = `${forPeople(i!)}, ${when(i!.onDate, i!.startTime, now)}`
      const moved = r.tell === 'moved'
      const said = () => db.execute(sql`update stay_order_item i set tell_host = null where i.id = ${r.id}::uuid and ${CHANGE} = ${r.change}`)
      // The whole stay is off since: nothing is made at its new time either
      if (moved && !r.going) {
        await said()
        continue
      }
      const { phones, count } = await pushToHost(r.organization_id, { title: moved ? `Moved for ${r.unit}` : `Cancelled for ${r.unit}`, body: moved ? `Now ${what}.` : `${r.tell === 'cancelled' ? `The guest cancelled ${what}` : `The stay moved, so ${what} is off`}. Please don't make it.`, url: `/host/${r.slug}`, tag: `item-${r.id}` }, now)
      const { unseenMinutes } = await rulesNow(IN_STAY_RULES, r.organization_id)
      if (count.failed && !count.sent && !count.held && Number(r.change) + unseenMinutes * 60_000 > now.getTime()) continue
      // Changed again meanwhile: that one is still to be said
      await said()
      await trace({ action: 'push_in_stay_change', subject: { type: 'booking', id: r.code }, outcome: count.failed ? 'failure' : 'success', facts: { change: r.tell, phones, ...count } })
      told.push(`${r.code}: ${phones} phones told of a change`)
    }
    return told
  })
}

/**
 * Tells the host's phones about each paid order, once (D311, D149's push).
 * The flat, what and when; never the guest's name or note. Held by the outbox
 * like every message (D88). The order is marked once it has gone, not before:
 * a stop in between sends it again a minute later, and a phone shows one,
 * since a notification with the same tag takes the other's place. One every
 * phone's service refused is tried each minute until the owners would be
 * emailed (`tellLateOrders()`). One server at a time (#1007, D462). `only`:
 * the order just paid, so its guest doesn't wait for anyone else's.
 */
export async function tellHostOrders(now = new Date(), only?: string): Promise<string[]> {
  const db = getAdminDB()
  return await db.transaction(async (alone) => {
    // Held for the whole run, on nothing anyone else waits for: the orders themselves stay free to change
    const [mine] = (await alone.execute(sql`select pg_try_advisory_xact_lock(hashtext('in_stay.push_orders')) as ok`)).rows as Array<{ ok: boolean }>
    if (!mine?.ok) return []
    const told: string[] = []
    const orders = (await db.execute(sql`
      select o.id, o.organization_id, o.on_credit, o.paid_at, b.code, u.label as unit, h.slug, h.name as host from stay_order o join booking b on b.id = o.booking_id join stay_unit u on u.id = o.unit_id join organization h on h.id = o.organization_id
      where o.status = 'paid' and o.notified_at is null and ${GOING_AHEAD} ${only ? sql`and o.id = ${only}::uuid` : sql``} order by o.paid_at limit 100`)).rows as unknown as Array<PaidOrder & { paid_at: Date | string }>
    for (const o of orders) {
      const mark = () => db.execute(sql`update stay_order set notified_at = now() where id = ${o.id}::uuid and notified_at is null`)
      // One they cancelled before this went is told as cancelled, not as new (#724)
      const items = (await orderWhat(o.id)).filter(i => i.status !== 'cant')
      if (!items.length) {
        await mark()
        continue
      }
      const { phones, count } = await pushToHost(o.organization_id, { title: `New order for ${o.unit}`, body: `${items.map(i => `${forPeople(i)}, ${when(i.onDate, i.startTime, now)}`).join('; ').slice(0, 200)}. ${o.on_credit ? 'On the company\'s bill' : 'Paid'}.`, url: `/host/${o.slug}`, tag: `order-${o.id}` }, now)
      const { unseenMinutes } = await rulesNow(IN_STAY_RULES, o.organization_id)
      // Nobody has it: the ones that weren't refused are gone for good
      if (count.failed && !count.sent && !count.held && new Date(o.paid_at).getTime() + unseenMinutes * 60_000 > now.getTime()) continue
      await mark()
      await trace({ action: 'push_in_stay_order', subject: { type: 'booking', id: o.code }, outcome: count.failed ? 'failure' : 'success', facts: { phones, ...count } })
      told.push(`${o.code}: ${phones} phones`)
    }
    return told
  })
}

/**
 * An order nobody has seen in time is emailed to the host's owners and
 * admins, once for each time it is new (D311), through the outbox: a row
 * first, then the send, tried again after a stop or a refusal (`sendOnce.ts`,
 * #1007, D462). When it can't be sent, a person is told to call the host
 * before the order is due.
 */
export async function tellLateOrders(now = new Date()): Promise<string[]> {
  const db = getAdminDB()
  // Since when each thing has waited: from the payment, or from a move that made it new again (#724)
  const since = sql`(select array_agg(floor(extract(epoch from coalesce(i.moved_at, o.paid_at)))::bigint::text order by coalesce(i.moved_at, o.paid_at)) from stay_order_item i where i.order_id = o.id and i.status = 'new')`
  const open = (await db.execute(sql`
    select o.id, o.organization_id, o.booking_id, ${since} as since, b.code, u.label as unit, h.slug, h.name as host from stay_order o join booking b on b.id = o.booking_id join stay_unit u on u.id = o.unit_id join organization h on h.id = o.organization_id
    where o.status = 'paid' and o.late_told_at is null and ${GOING_AHEAD} and o.paid_at < now() and exists (select 1 from stay_order_item i where i.order_id = o.id and i.status = 'new') order by o.paid_at limit 200`)).rows as unknown as Array<PaidOrder & { since: string[], booking_id: string }>
  const told: string[] = []
  const s = receiptSettings()
  for (const o of open) {
    const { unseenMinutes } = await rulesNow(IN_STAY_RULES, o.organization_id)
    // The message is about the last thing to have waited too long, so one moved is told of again though another is still unseen
    const late = o.since.filter(x => Number(x) * 1000 + unseenMinutes * 60_000 <= now.getTime())
    if (!late.length) continue
    const items = (await orderWhat(o.id)).filter(i => i.status === 'new')
    if (!items.length) continue
    const about = `${o.id}:${late.at(-1)}`
    const email = await emailOnce({ bookingId: o.booking_id, code: o.code, audience: 'staff', kind: 'in_stay_late', subject: about }, oneEmail(s, await ownerEmails(o.organization_id), {
      subject: `Not seen yet: an order for ${o.unit} (${o.code})`,
      text: [`A guest in ${o.unit} ordered ${unseenMinutes} minutes ago, and nobody has tapped "I've seen it".`, '', ...items.map(i => `- ${forPeople(i)}, ${when(i.onDate, i.startTime, now)}`), '', `Open Today: ${s.base}/host/${o.slug}`, '', 'Each order is emailed once, and again if the guest moves it.', brandSignOff(s.brand)].join('\n')
    }, `in-stay-late-${about}`))
    if (email.tried) {
      await trace({ action: 'in_stay_order_late', subject: { type: 'booking', id: o.code }, outcome: email.tried.startsWith('failed') ? 'failure' : 'success', facts: { email: email.tried } })
      told.push(`${o.code} not seen: ${email.tried}`)
    }
    if (needsCallBy(email, startOf(items[0]!)) && !await raiseUntold(`in_stay_late:${about}`, o.code, `Nobody at ${o.host} has seen an order for ${o.unit} (${forPeople(items[0]!)}, ${when(items[0]!.onDate, items[0]!.startTime, now)}), and the email about it was refused. Call them.`)) continue
    if (email.state === 'waiting') continue
    // Once nothing in it is still to become late. Moved meanwhile, it is new again
    if (late.length < o.since.length) continue
    await db.execute(sql`update stay_order o set late_told_at = now() where o.id = ${o.id}::uuid and o.late_told_at is null and coalesce(${since}[array_length(${since}, 1)], ${o.since.at(-1)!}) = ${o.since.at(-1)!}`)
  }
  return told
}
/** When it is due; one for a whole day, at the end of it. Ghana keeps GMT all year */
const startOf = (i: { onDate: string, startTime: string }) => new Date(`${i.onDate}T${i.startTime.slice(0, 5) || '23:59'}:00Z`)

type PartnerLine = { id: string, label: string, on_date: string, start_time: string, unit_label: string | null, units: number, code: string, partner_id: string, slug: string, host: string }
const partnerText = (r: PartnerLine, s: ReturnType<typeof receiptSettings>, body: string[]) => [...body, '', `Your trips: ${s.base}/admin/${r.slug}/partner/trips`, brandSignOff(s.brand)].join('\n')
const whatOf = (r: PartnerLine, now: Date) => `${r.label} (${r.unit_label ?? r.units}), ${when(r.on_date, r.start_time.slice(0, 5), now)}`

/**
 * A partner is told, once, of what a guest ordered from it (D310): one email
 * to its owners and admins and one text, each with its own row first and
 * tried again after a stop or a refusal (`sendOnce.ts`, #1007, D462), while
 * the order is still to come. `partner_notified_at` says nothing is left to
 * try; when nobody has it, a person is told to call them.
 */
export async function tellPartnerOrders(now = new Date()): Promise<string[]> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select l.id, l.organization_id, l.label, l.on_date::text as on_date, l.start_time, l.units, l.unit_label, l.booking_id, b.code, p.id as partner_id, p.name as partner_name, p.slug, h.name as host
    from booking_line l join booking b on b.id = l.booking_id join organization p on p.id = l.supplier_organization_id join organization h on h.id = l.organization_id
    where l.stay_order_id is not null and l.status = 'accepted' and l.partner_notified_at is null and l.supplier_organization_id <> l.organization_id
      and ${STARTS} > (now() at time zone 'utc') - interval '1 day'
    order by l.on_date, l.start_time limit 200`)).rows as unknown as Array<PartnerLine & { organization_id: string, booking_id: string, partner_name: string }>
  const s = receiptSettings()
  const told: string[] = []
  for (const listed of rows) {
    // As it is now: moved or called off while the ones before it were sent, the partner hears of that, not of what it was
    const r = await asItIs(listed)
    if (!r) continue
    const start = startOf({ onDate: r.on_date, startTime: r.start_time })
    const { partnerLateHours } = await rulesNow(IN_STAY_RULES, r.organization_id)
    if (start.getTime() + partnerLateHours * 3_600_000 < now.getTime()) {
      // Paid at the last minute, or the site was down: a notice now would be about something that is over
      const [{ heard }] = (await db.execute(sql`select ${HEARD} as heard from booking_line l where l.id = ${r.id}::uuid`)).rows as [{ heard: boolean }]
      if (!heard && !await raiseUntold(raiseKey(r), r.code, `A guest at ${r.host} booked and paid for ${whatOf(r, now)}, and ${r.partner_name} was never told: its time had passed. Call them, and the guest.`)) continue
      await db.execute(sql`update booking_line set partner_notified_at = now() where id = ${r.id}::uuid and partner_notified_at is null`)
      continue
    }
    const target = { bookingId: r.booking_id, code: r.code, audience: 'partner' as const, kind: ORDER_KIND, subject: r.id, lineId: r.id }
    // The time is in the key: moved before it went, it goes with the new one (#724)
    const email = await emailOnce(target, oneEmail(s, await ownerEmails(r.partner_id), {
      subject: `Booked: ${r.label} (${r.code})`,
      text: partnerText(r, s, [`A guest staying at ${r.host} has booked ${whatOf(r, now)}.`, '', `Booking ${r.code}. There is nothing to answer: it is confirmed.`])
    }, `in-stay-partner-${r.id}-${r.on_date}-${r.start_time}`))
    const [profile] = await db.select({ phone: partnerProfile.whatsappContact }).from(partnerProfile).where(eq(partnerProfile.organizationId, r.partner_id)).limit(1)
    const still = profile?.phone ? await asItIs(r) : null
    const phone = still ? await phoneOnce(target, () => sendToPhone(target, profile!.phone!, null, `Booked: ${whatOf(still, now)}. ${r.code}, a guest at ${r.host}. Nothing to answer.`)) : null
    const result: Record<string, string> = { ...(email.tried ? { email: email.tried } : {}), ...(phone?.tried ? { sms: phone.tried.split(' ').slice(1).join(' ') } : !profile?.phone && email.tried ? { sms: 'no_address' } : {}) }
    if (Object.keys(result).length) {
      await trace({ action: 'partner.in_stay_told', subject: { type: 'booking', id: r.code }, outcome: Object.values(result).some(v => ['sent', 'held'].includes(v)) ? 'success' : 'failure', facts: { line: r.id, ...result } })
      told.push(`${r.code} ${r.label}: ${Object.entries(result).map(([k, v]) => `${k} ${v}`).join(', ')}`)
    }
    const sent = [email, ...(phone ? [phone] : [])]
    if (sent.some(x => x.went)) await changedMeanwhile(r)
    if (!sent.some(x => x.went) && sent.some(x => needsCallBy(x, start))) {
      if (!await raiseUntold(raiseKey(r), r.code, `A guest at ${r.host} has booked and paid for ${whatOf(r, now)}, and ${r.partner_name} couldn't be told: every message was refused. Call them.`)) continue
    }
    if (sent.some(x => x.state === 'waiting')) continue
    await db.execute(sql`update booking_line set partner_notified_at = now() where id = ${r.id}::uuid and partner_notified_at is null`)
  }
  return told
}
/** The first notice of an order, in `message_log` */
const ORDER_KIND = 'in_stay_partner'
/** The partner has it, or may (`mayHaveHeard()`, #1007). One only refused hasn't reached them, so they hear of the order as it is now, or not at all */
const HEARD = sql`(l.partner_notified_at is not null or ${mayHaveHeard(sql`l.id`, [ORDER_KIND])})`
const STARTS = sql`(l.on_date + coalesce(nullif(l.start_time, ''), '23:59')::time)`
/** With its time, so one moved after a person was asked to call has them called about the new one */
const raiseKey = (r: PartnerLine) => `${ORDER_KIND}:${r.id}:${r.on_date}T${r.start_time}`
/** A line as it is now; null once it is off */
async function asItIs<T extends PartnerLine>(r: T): Promise<T | null> {
  const [l] = (await getAdminDB().execute(sql`select l.on_date::text as on_date, l.start_time, l.units, l.unit_label from booking_line l where l.id = ${r.id}::uuid and l.status = 'accepted'`)).rows as Array<Pick<PartnerLine, 'on_date' | 'start_time' | 'units' | 'unit_label'>>
  return l ? { ...r, ...l } : null
}

/** Moved or called off in the moment between reading an order and telling its partner: the change didn't know they would hear, so it is left to be said after all (#1155) */
async function changedMeanwhile(r: PartnerLine) {
  const now = await asItIs(r)
  if (now && now.on_date === r.on_date && now.start_time === r.start_time) return
  await getAdminDB().execute(sql`update stay_order_item set tell_partner = ${now ? 'moved' : 'off'} where booking_line_id = ${r.id}::uuid and tell_partner is null and changed_at is not null`)
}

/**
 * A partner who was told to come is told the new time, when the guest moved
 * it (#724, D338) or the stay moved (#793), or not to come, when the host said
 * no (D312), the guest cancelled it or the stay moved without it. Each change
 * is a message of its own, named for the thing and when it changed: its row
 * first, tried again after a stop or a refusal and never twice (`sendOnce.ts`,
 * #1155, D462). `tell_partner` is cleared when nothing is left to try. When
 * nobody has it in good time before they would come, a person calls them.
 */
export async function tellPartnerChanges(now = new Date(), only?: string): Promise<string[]> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select l.id, i.id as item, ${CHANGE} as change, i.tell_partner as tell, i.told_for, i.guest_cancelled_at is not null as by_guest, l.organization_id, l.booking_id, l.label, l.on_date::text as on_date, l.start_time, l.units, l.unit_label, b.code, p.id as partner_id, p.name as partner_name, p.slug, h.name as host
    from stay_order_item i join booking_line l on l.id = i.booking_line_id join booking b on b.id = l.booking_id join organization p on p.id = l.supplier_organization_id join organization h on h.id = l.organization_id
    where i.tell_partner is not null ${only ? sql`and i.id = ${only}::uuid` : sql``} order by i.changed_at limit 200`)).rows as unknown as Array<PartnerLine & { item: string, change: string, tell: ToldPartner, told_for: Date | string, by_guest: boolean, organization_id: string, booking_id: string, partner_name: string }>
  const s = receiptSettings()
  const told: string[] = []
  for (const r of rows) {
    const off = r.tell === 'off'
    // Changed again while the ones before it were sent: that is another message. A whole booking called off since says so itself
    const [as] = (await db.execute(sql`select (i.tell_partner is not null and ${CHANGE} = ${r.change}) as same, l.status = 'accepted' and ${GOING_AHEAD} as coming from stay_order_item i join booking_line l on l.id = i.booking_line_id join booking b on b.id = l.booking_id where i.id = ${r.item}::uuid`)).rows as Array<{ same: boolean, coming: boolean }>
    if (!as?.same) continue
    const said = () => db.execute(sql`update stay_order_item i set tell_partner = null where i.id = ${r.item}::uuid and ${CHANGE} = ${r.change}`)
    if (!off && !as.coming) {
      await said()
      continue
    }
    const start = startOf({ onDate: r.on_date, startTime: r.start_time })
    // What is off is said by the time they have it for: a move still unsaid would mean nothing to them
    const had = new Date(r.told_for)
    const time = had.toISOString().slice(11, 16)
    const what = whatOf(off && had.getTime() !== start.getTime() ? { ...r, on_date: today(had), start_time: time === '23:59' ? '' : time } : r, now)
    const by = r.by_guest ? 'A guest at ' + r.host : r.host
    const kind = off ? 'in_stay_off' : 'in_stay_moved'
    const target = { bookingId: r.booking_id, code: r.code, audience: 'partner' as const, kind, subject: `${r.item}:${r.change}`, lineId: r.id }
    const untold = (why: string) => raiseUntold(`${kind}:${r.item}:${r.change}`, r.code, `${off ? `${by} has called off ${what}` : `An order at ${r.host} has moved: it is now ${what}`}, and ${r.partner_name} ${why}. Call them.`)
    const { partnerLateHours } = await rulesNow(IN_STAY_RULES, r.organization_id)
    if (Math.max(start.getTime(), off ? had.getTime() : 0) + partnerLateHours * 3_600_000 < now.getTime()) {
      // The site was down, or every try was refused: a message now would be about something that is over
      const [{ heard }] = (await db.execute(sql`select ${mayHaveHeard(sql`${r.id}::uuid`, [kind], target.subject)} as heard`)).rows as [{ heard: boolean }]
      if (heard || await untold('was never told: its time had passed')) await said()
      continue
    }
    const email = await emailOnce(target, oneEmail(s, await ownerEmails(r.partner_id), {
      subject: `${off ? 'Not needed' : 'New time'}: ${r.label} (${r.code})`,
      text: partnerText(r, s, off
        ? [`${by} has called off ${what}. Please don't go.`, '', `Booking ${r.code}.`]
        : [`${r.tell === 'stay_moved' ? `${r.host} has moved a guest's stay, and ${r.label} with it` : `A guest at ${r.host} has moved ${r.label}`}. It is now ${what}.`, '', `Booking ${r.code}. There is nothing to answer.`])
    }, `in-stay-change-${r.item}-${r.change}`))
    const [profile] = await db.select({ phone: partnerProfile.whatsappContact }).from(partnerProfile).where(eq(partnerProfile.organizationId, r.partner_id)).limit(1)
    const phone = profile?.phone ? await phoneOnce(target, () => sendToPhone(target, profile.phone!, null, off ? `Not needed: ${what}. ${r.code}, called off by ${r.by_guest ? `the guest at ${r.host}` : r.host}. Please don't go.` : `New time: ${what}. ${r.code}, a guest at ${r.host}. Nothing to answer.`)) : null
    const result: Record<string, string> = { ...(email.tried ? { email: email.tried } : {}), ...(phone?.tried ? { sms: phone.tried.split(' ').slice(1).join(' ') } : !profile?.phone && email.tried ? { sms: 'no_address' } : {}) }
    if (Object.keys(result).length) {
      await trace({ action: `partner.${kind}`, subject: { type: 'booking', id: r.code }, outcome: Object.values(result).some(v => ['sent', 'held'].includes(v)) ? 'success' : 'failure', facts: { line: r.id, ...result } })
      told.push(`${r.code} ${r.label} ${off ? 'off' : 'moved'}: ${Object.entries(result).map(([k, v]) => `${k} ${v}`).join(', ')}`)
    }
    const sent = [email, ...(phone ? [phone] : [])]
    if (!sent.some(x => x.went) && sent.some(x => needsCallBy(x, had < start ? had : start)) && !await untold('couldn\'t be told: every message was refused')) continue
    if (sent.some(x => x.state === 'waiting')) continue
    // Nothing was refused, and nothing went: there was nowhere to send it
    if (!sent.some(x => x.went) && !await untold('couldn\'t be told: we have no email or phone number for them that works')) continue
    await said()
  }
  return told
}
