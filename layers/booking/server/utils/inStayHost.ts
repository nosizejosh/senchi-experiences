/**
 * The host's side of in-stay ordering (#66, D309 to D312): the day the host
 * app keeps on the phone, the taps it sends (now or when the signal
 * returns), an item the host can't do and its money back, and the flats' QR
 * cards and menu. docs/code/62-in-stay.md
 */
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { booking, bookingLine, moneyAttention, organization, paymentRefund, payoutItem, product, stayOrder, stayOrderItem, stayTap, stayUnit, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { addDaysIso } from '../../../catalogue/shared/utils/quote'
import { CANT_WORDS, clampTap, forPeople, stayWindow, tapItem, type CantReason, type HostDay, type HostItem, type HostStay, type HostStop, type ItemStatus, type ItemTap, type StayTapKind } from '../../shared/utils/inStay'
import { IN_STAY_RULES } from '../../shared/utils/inStayRules'
import { raiseAttention } from './attention'
import { refreshBookingTaxes } from './bookingTaxes'
import { tellPartnerRefused } from './inStayOrders'
import { newUnitCode } from './inStayPass'
import { RefundUnclear } from '../../../payments/server/utils/paystack'
import { prepareRefund, sendRefund } from './refundPayment'
import { BookingError } from './submitBooking'

const isoDay = (d: Date) => d.toISOString().slice(0, 10)
const firstName = (n: string) => n.split(' ')[0] ?? n
const cedis = (p: number) => `GH₵${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
const GOING = ['awaiting_partner', 'confirmed', 'balance_due', 'paid'] as const

/**
 * Today and tomorrow for one host, as its app keeps them on the phone (D311):
 * flats, first names, how many, what and when, and what was paid for each
 * item. No phone number, email, booking code or total ever goes in here.
 */
export async function hostDay(organizationId: string, user: { id: string }, canRefund: boolean, now = new Date()): Promise<HostDay> {
  const db = getAdminDB()
  const today = isoDay(now)
  const tomorrow = addDaysIso(today, 1)
  const rules = await rulesNow(IN_STAY_RULES, organizationId)
  const units = await db.select({ productId: stayUnit.productId, label: stayUnit.label, id: stayUnit.id }).from(stayUnit).where(eq(stayUnit.organizationId, organizationId))
  const unitOf = new Map(units.map(u => [u.productId, u.label]))
  const [items, trips] = await Promise.all([
    db.select({ i: stayOrderItem, paidAt: stayOrder.paidAt, note: stayOrder.note, unit: stayUnit.label, who: booking.contactName }).from(stayOrderItem)
      .innerJoin(stayOrder, eq(stayOrder.id, stayOrderItem.orderId)).innerJoin(stayUnit, eq(stayUnit.id, stayOrder.unitId)).innerJoin(booking, eq(booking.id, stayOrderItem.bookingId))
      .where(and(eq(stayOrderItem.organizationId, organizationId), eq(stayOrder.status, 'paid'), ne(booking.status, 'cancelled'), ne(booking.status, 'refunded'),
        // Everything still to do, whatever its day; what's done or refused only while it matters today
        sql`(${stayOrderItem.status} in ('new', 'seen', 'on_way') or (${stayOrderItem.status} = 'cant' and ${stayOrderItem.refundId} is null) or (${stayOrderItem.statusAt} >= ${today}::date))`))
      .orderBy(asc(stayOrderItem.onDate), asc(stayOrderItem.startTime)).limit(200),
    db.select({ id: booking.id, date: booking.onDate, nights: booking.nights, guests: booking.guests, who: booking.contactName }).from(booking)
      .where(and(eq(booking.organizationId, organizationId), inArray(booking.status, [...GOING]), sql`${booking.onDate} <= ${tomorrow}::date and ${booking.onDate} + coalesce(${booking.nights}, 0) >= ${today}::date`)).limit(200)
  ])
  const ids = trips.map(t => t.id)
  const lines = ids.length
    ? await db.select({ id: bookingLine.id, bookingId: bookingLine.bookingId, productId: bookingLine.productId, label: bookingLine.label, onDate: bookingLine.onDate, startTime: bookingLine.startTime, status: bookingLine.status, basis: bookingLine.priceBasis }).from(bookingLine).where(and(inArray(bookingLine.bookingId, ids), isNull(bookingLine.stayOrderId))).orderBy(asc(bookingLine.sortOrder))
    : []
  const lineIds = lines.map(l => l.id)
  const inOut = lineIds.length ? await db.select({ line: stayTap.lineId, kind: stayTap.kind, at: stayTap.tappedAt }).from(stayTap).where(and(inArray(stayTap.lineId, lineIds), eq(stayTap.result, 'applied'))).orderBy(asc(stayTap.tappedAt)) : []
  const tapAt = (line: string, kind: string) => inOut.find(t => t.line === line && t.kind === kind)?.at.toISOString() ?? null
  const stays: HostStay[] = []
  const stops: HostStop[] = []
  for (const t of trips) {
    const mine = lines.filter(l => l.bookingId === t.id && !['cancelled', 'declined'].includes(l.status))
    const flats = [...new Set(mine.filter(l => l.productId && unitOf.has(l.productId)).map(l => l.productId!))]
    for (const f of flats) {
      const w = stayWindow(mine, f, { date: t.date, nights: t.nights })
      const line = mine.find(l => l.productId === f && l.status === 'accepted')
      if (!w || !line || w.until < today || w.from > tomorrow) continue
      stays.push({ lineId: line.id, unit: unitOf.get(f)!, who: firstName(t.who), guests: t.guests, from: w.from, until: w.until, arriveTime: line.startTime.slice(0, 5), arrivedAt: tapAt(line.id, 'arrived'), leftAt: tapAt(line.id, 'left') })
    }
    for (const l of mine) if (l.basis !== 'night' && (l.onDate === today || l.onDate === tomorrow)) stops.push({ id: l.id, unit: flats[0] ? unitOf.get(flats[0])! : null, who: firstName(t.who), label: l.label, date: l.onDate, time: l.startTime.slice(0, 5), guests: t.guests })
  }
  return {
    user: user.id, at: now.toISOString(), today, keepDays: rules.phoneDays, unseenMinutes: rules.unseenMinutes, canRefund,
    items: items.map((r): HostItem => ({ id: r.i.id, unit: r.unit, who: firstName(r.who), label: forPeople(r.i.label, r.i.priceBasis, r.i.people), date: r.i.onDate, time: r.i.startTime, status: r.i.status as ItemStatus, statusAt: r.i.statusAt?.toISOString() ?? null, paidAt: r.paidAt!.toISOString(), paid: r.i.amountPesewas, note: r.note, owed: r.i.status === 'cant' && !r.i.refundId, cantReason: r.i.cantReason as CantReason | null })),
    stays, stops
  }
}

export interface TapIn { id: string, kind: StayTapKind, item?: string, line?: string, at: string }
/** ok: counted (again, for one sent twice); too_late: it changed meanwhile, so the guest isn't shown it; gone: not this host's, or no longer there */
export type TapResult = { id: string, result: 'ok' | 'too_late' | 'gone' }

/**
 * The host app's taps (D311), in the order they were made. Each has the
 * phone's own id, so one sent twice (no answer, then again) counts once, and
 * its time is the phone's, kept between when it could first have been made
 * and now. No tap here moves money.
 */
export async function applyTaps(organizationId: string, taps: TapIn[], userId: string, now = new Date()): Promise<TapResult[]> {
  const db = getAdminDB()
  const out: TapResult[] = []
  for (const t of [...taps].sort((a, b) => a.at.localeCompare(b.at))) {
    out.push(await db.transaction(async (tx): Promise<TapResult> => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`stay-tap:${t.id}`}, 0))`)
      const [had] = await tx.select({ org: stayTap.organizationId, result: stayTap.result }).from(stayTap).where(eq(stayTap.id, t.id)).limit(1)
      if (had) return { id: t.id, result: had.org !== organizationId ? 'gone' : had.result === 'applied' ? 'ok' : 'too_late' }
      if (t.item) {
        const [i] = await tx.select().from(stayOrderItem).where(and(eq(stayOrderItem.id, t.item), eq(stayOrderItem.organizationId, organizationId))).for('update')
        if (!i) return { id: t.id, result: 'gone' }
        const [o] = await tx.select({ paidAt: stayOrder.paidAt, status: booking.status }).from(stayOrder).innerJoin(booking, eq(booking.id, stayOrder.bookingId)).where(eq(stayOrder.id, i.orderId)).limit(1)
        const at = clampTap(t.at, o!.paidAt ?? now, now)
        const r = o!.status === 'paid' ? tapItem(i.status as ItemStatus, t.kind as ItemTap) : { status: i.status as ItemStatus, result: 'too_late' as const, moved: false }
        await tx.insert(stayTap).values({ id: t.id, organizationId, bookingId: i.bookingId, itemId: i.id, kind: t.kind, tappedAt: at, result: r.result, byUserId: userId })
        if (r.moved) await tx.update(stayOrderItem).set({ status: r.status, statusAt: at }).where(eq(stayOrderItem.id, i.id))
        return { id: t.id, result: r.result === 'applied' ? 'ok' : 'too_late' }
      }
      const [l] = await tx.select({ id: bookingLine.id, bookingId: bookingLine.bookingId, status: bookingLine.status, onDate: bookingLine.onDate, trip: booking.status }).from(bookingLine).innerJoin(booking, eq(booking.id, bookingLine.bookingId))
        .innerJoin(stayUnit, and(eq(stayUnit.productId, bookingLine.productId), eq(stayUnit.organizationId, organizationId))).where(and(eq(bookingLine.id, t.line!), eq(bookingLine.organizationId, organizationId))).limit(1)
      if (!l) return { id: t.id, result: 'gone' }
      const on = l.status === 'accepted' && (GOING as readonly string[]).includes(l.trip) && l.onDate <= isoDay(now)
      await tx.insert(stayTap).values({ id: t.id, organizationId, bookingId: l.bookingId, lineId: l.id, kind: t.kind, tappedAt: clampTap(t.at, new Date(`${l.onDate}T00:00:00Z`), now), result: on ? 'applied' : 'too_late', byUserId: userId })
      return { id: t.id, result: on ? 'ok' : 'too_late' }
    }))
  }
  return out
}

/**
 * The host can't do an item (D312): any member says so, with signal and a
 * reason. Its line is declined, its place goes back, and the booking's total
 * comes down by it, so its money is owed back to the guest. Sending it is
 * for owners and admins with two-step sign-in (D104), at once when one of
 * them says no, otherwise raised for them. A done item can't be refused.
 */
export async function cantDo(organizationId: string, itemId: string, reason: CantReason, by: { userId: string, mayRefund: boolean }, now = new Date()) {
  const db = getAdminDB()
  const [found] = await db.select({ bookingId: stayOrderItem.bookingId }).from(stayOrderItem).where(and(eq(stayOrderItem.id, itemId), eq(stayOrderItem.organizationId, organizationId))).limit(1)
  if (!found) throw new BookingError(404, 'Order not found')
  const done = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from booking where id = ${found.bookingId}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.bookingId)).limit(1)
    const [i] = await tx.select().from(stayOrderItem).where(eq(stayOrderItem.id, itemId)).for('update')
    if (!['new', 'seen', 'on_way'].includes(i!.status)) throw new BookingError(409, i!.status === 'done' ? 'This is done, so it can\'t be refused.' : 'This one is already refused.')
    if (b!.status !== 'paid') throw new BookingError(409, 'This booking has ended, so its own cancelling decides what goes back.')
    // Its partner has been paid for it: the money is settled between people, not by a tap weeks later
    const [settled] = await tx.select({ id: payoutItem.id }).from(payoutItem).where(eq(payoutItem.bookingLineId, i!.bookingLineId!)).limit(1)
    if (settled) throw new BookingError(409, 'Its partner\'s payout has been made up, so ask 82Brands to refund it.')
    await tx.update(stayOrderItem).set({ status: 'cant', statusAt: now, cantReason: reason }).where(eq(stayOrderItem.id, itemId))
    await tx.execute(sql`insert into stay_tap (id, organization_id, booking_id, item_id, kind, tapped_at, result, by_user_id) values (gen_random_uuid(), ${organizationId}::uuid, ${b!.id}::uuid, ${itemId}::uuid, 'cant', ${now.toISOString()}::timestamptz, 'applied', ${by.userId}::uuid)`)
    await tx.update(bookingLine).set({ status: 'declined', declineReason: 'partner' }).where(eq(bookingLine.id, i!.bookingLineId!))
    const held = (await tx.execute(sql`select id, slot_id, quantity from hold where stay_order_item_id = ${itemId}::uuid and status = 'converted' order by slot_id`)).rows as Array<{ id: string, slot_id: string, quantity: number }>
    for (const h of held) {
      await tx.execute(sql`update slot set booked = greatest(0, booked - ${h.quantity}), updated_at = now() where id = ${h.slot_id}::uuid`)
      await tx.execute(sql`update hold set status = 'released', updated_at = now() where id = ${h.id}::uuid`)
    }
    await tx.update(booking).set({ totalPesewas: b!.totalPesewas! - i!.amountPesewas, inStayPesewas: b!.inStayPesewas - i!.amountPesewas }).where(eq(booking.id, b!.id))
    await refreshBookingTaxes(tx, b!.id)
    return { code: b!.code, amount: i!.amountPesewas, label: i!.label, line: i!.bookingLineId! }
  })
  await logAuditEvent({ userId: by.userId, category: 'booking', action: 'booking.in_stay_refused', targetType: 'booking', targetId: done.code, details: JSON.stringify({ item: itemId, product: done.label, reason, amountPesewas: done.amount }) })
  await tellPartnerRefused(done.line, now).catch(err => console.error('[in-stay] Could not tell the partner:', String((err as Error).message).slice(0, 160)))
  if (by.mayRefund) {
    try {
      await refundItem(organizationId, itemId, { userId: by.userId })
      return { code: done.code, amountPesewas: done.amount, refund: 'sent' as const }
    }
    catch (err) {
      if ((err as { statusCode?: number }).statusCode === 502) return { code: done.code, amountPesewas: done.amount, refund: 'unclear' as const }
      console.error(`[in-stay] Refund for ${done.code} did not start: ${String((err as Error).message).slice(0, 160)}`)
    }
  }
  await raiseAttention({ kind: 'refund_not_started', key: `in_stay_cant:${itemId}`, bookingCode: done.code, amountPesewas: done.amount, detail: `The host can't do "${done.label}" (${CANT_WORDS[reason]}), so ${cedis(done.amount)} is owed back to the guest. An owner or admin of the host sends it from Today, with two-step sign-in.` })
  return { code: done.code, amountPesewas: done.amount, refund: 'owed' as const }
}

/** A booking still owes a refused item's money while it stands or is over; once cancelled, the cancellation sent it (`planCancel()`) */
const OWES = ['paid', 'completed'] as const

/** Sends an item's money back (D312): exactly what was paid for it, from the payment that paid it, once. The route asks for an owner or admin with two-step sign-in */
export async function refundItem(organizationId: string, itemId: string, by: { userId: string }) {
  const db = getAdminDB()
  const [found] = await db.select({ bookingId: stayOrderItem.bookingId }).from(stayOrderItem).where(and(eq(stayOrderItem.id, itemId), eq(stayOrderItem.organizationId, organizationId))).limit(1)
  if (!found) throw new BookingError(404, 'Order not found')
  const claimed = await db.transaction(async (tx) => {
    // The booking first, as cancelling does: a cancellation counts what is owed here, so it must not go back twice
    await tx.execute(sql`select id from booking where id = ${found.bookingId}::uuid for update`)
    const [i] = await tx.select().from(stayOrderItem).where(and(eq(stayOrderItem.id, itemId), eq(stayOrderItem.organizationId, organizationId))).for('update')
    if (!i) throw new BookingError(404, 'Order not found')
    if (i.status !== 'cant') throw new BookingError(409, 'Only something the host can\'t do is refunded here.')
    if (i.refundId) throw new BookingError(409, 'This is already on its way back.')
    const [o] = await tx.select({ paid: stayOrder.appliedPaymentId, code: booking.code, status: booking.status }).from(stayOrder).innerJoin(booking, eq(booking.id, stayOrder.bookingId)).where(eq(stayOrder.id, i.orderId)).limit(1)
    if (!(OWES as readonly string[]).includes(o!.status)) throw new BookingError(409, 'This booking was cancelled, which already decided what goes back, this included.')
    const prepared = await prepareRefund(tx, o!.paid!, { amountPesewas: i.amountPesewas, reason: 'partner_declined', userId: by.userId })
    await tx.update(stayOrderItem).set({ refundId: prepared.refundId }).where(eq(stayOrderItem.id, i.id))
    return { prepared, code: o!.code }
  })
  try {
    await sendRefund(claimed.prepared, { reason: 'partner_declined', userId: by.userId })
  }
  catch (err) {
    const status = (err as { statusCode?: number }).statusCode
    if (!(err instanceof BookingError) && !(status && status >= 400 && status < 500)) {
      // No clear answer: Paystack may have sent it. Kept as on its way, and a person checks before anyone sends it again
      // `RefundUnclear` left it pending, and Paystack's news may have settled it while we waited (#777): never put back
      if (!(err instanceof RefundUnclear)) await db.update(paymentRefund).set({ status: 'pending' }).where(eq(paymentRefund.id, claimed.prepared.refundId))
      await raiseAttention({ kind: 'refund_not_started', key: `in_stay_unclear:${claimed.prepared.refundId}`, bookingCode: claimed.code, reference: claimed.prepared.reference, amountPesewas: claimed.prepared.amount, detail: 'Paystack gave no clear answer to this refund for an in-stay order. Look for it in Paystack before sending it again.' })
      throw new BookingError(502, 'Paystack didn\'t answer clearly, so it may have gone. 82Brands is checking; don\'t send it again.')
    }
    // Paystack refused: owed again, so it can be sent once that is sorted out
    await db.update(stayOrderItem).set({ refundId: null }).where(and(eq(stayOrderItem.id, itemId), eq(stayOrderItem.refundId, claimed.prepared.refundId)))
    throw err
  }
  await db.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: by.userId }).where(and(eq(moneyAttention.dedupeKey, `in_stay_cant:${itemId}`), eq(moneyAttention.status, 'open')))
  return { code: claimed.code, amountPesewas: claimed.prepared.amount }
}

/** What Today says about orders (D311): not seen yet (late after the host's minutes) and money to send back. No guest contact */
export async function todayOrders(organizationId: string, now = new Date()) {
  const { unseenMinutes } = await rulesNow(IN_STAY_RULES, organizationId)
  const rows = await getAdminDB().select({ i: stayOrderItem, paidAt: stayOrder.paidAt, unit: stayUnit.label, code: booking.code, who: booking.contactName }).from(stayOrderItem)
    .innerJoin(stayOrder, eq(stayOrder.id, stayOrderItem.orderId)).innerJoin(stayUnit, eq(stayUnit.id, stayOrder.unitId)).innerJoin(booking, eq(booking.id, stayOrderItem.bookingId))
    .where(and(eq(stayOrderItem.organizationId, organizationId), sql`((${booking.status} = 'paid' and ${stayOrderItem.status} in ('new', 'seen', 'on_way')) or (${booking.status} in ('paid', 'completed') and ${stayOrderItem.status} = 'cant' and ${stayOrderItem.refundId} is null))`))
    .orderBy(asc(stayOrderItem.onDate), asc(stayOrderItem.startTime)).limit(100)
  const today = isoDay(now)
  const STATE: Record<string, string> = { new: 'not seen yet', seen: 'seen', on_way: 'on its way' }
  return rows.map((r) => {
    const owed = r.i.status === 'cant'
    const due = `${r.i.onDate}T${r.i.startTime || '23:59'}:00.000Z`
    const late = owed || (r.i.status === 'new' && r.paidAt!.getTime() + unseenMinutes * 60_000 <= now.getTime()) || Date.parse(due) < now.getTime()
    const day = r.i.onDate === today ? 'today' : r.i.onDate === addDaysIso(today, 1) ? 'tomorrow' : r.i.onDate
    return { code: r.code, item: r.i.id, owed, amountPesewas: r.i.amountPesewas, title: owed ? `Send ${cedis(r.i.amountPesewas)} back · ${r.unit}` : `${r.unit} · ${forPeople(r.i.label, r.i.priceBasis, r.i.people)}`, detail: owed ? `${r.i.label} can't be done · ${firstName(r.who)}` : `${firstName(r.who)} · ${day}${r.i.startTime ? ` ${r.i.startTime}` : ''} · ${STATE[r.i.status]}`, due, late }
  })
}

/* ----------------------------------------------- flats, cards and the menu */

/** Whether a published thing can go on the menu, and why not: it must sell without asking, at a price */
const menuProblem = (p: { status: string, bookingMode: string, guestPricePesewas: number | null, airportPickup: boolean }) => p.status !== 'published' ? 'Not published' : p.guestPricePesewas == null ? 'No price yet' : p.airportPickup ? 'An airport pick-up needs its flight' : p.bookingMode !== 'instant' ? 'It asks the partner first' : null

export async function inStaySetup(organizationId: string) {
  const db = getAdminDB()
  const [products, units] = await Promise.all([
    db.select({ id: product.id, name: product.name, slug: product.slug, kind: product.kind, status: product.status, bookingMode: product.bookingMode, guestPricePesewas: product.guestPricePesewas, priceBasis: product.priceBasis, noticeHours: product.noticeHours, inStay: product.inStay, airportPickup: product.airportPickup, supplierId: product.supplierOrganizationId, supplier: organization.name })
      .from(product).innerJoin(organization, eq(organization.id, product.supplierOrganizationId)).where(eq(product.organizationId, organizationId)).orderBy(asc(product.name)),
    db.select().from(stayUnit).where(eq(stayUnit.organizationId, organizationId))
  ])
  return {
    // The host's own stays; a partner lodge has its own people
    flats: products.filter(p => p.kind === 'stay_night' && p.supplierId === organizationId).map((p) => {
      const u = units.find(x => x.productId === p.id)
      return { product: p.id, name: p.name, unit: u ? { id: u.id, label: u.label, code: u.code, active: u.active, codeChangedAt: u.codeChangedAt.toISOString() } : null }
    }),
    menu: products.filter(p => p.kind !== 'stay_night').map(p => ({ product: p.id, name: p.name, kind: p.kind, by: p.supplierId === organizationId ? null : p.supplier, guestPricePesewas: p.guestPricePesewas, priceBasis: p.priceBasis, noticeHours: p.noticeHours, inStay: p.inStay as 'no' | 'also' | 'only', problem: menuProblem(p) }))
  }
}

/** Turns a flat's card on or off and names it; its first time on gives it a code */
export async function setUnit(organizationId: string, productId: string, input: { active: boolean, label: string }, userId: string) {
  const db = getAdminDB()
  const [p] = await db.select({ id: product.id, slug: product.slug }).from(product).where(and(eq(product.id, productId), eq(product.organizationId, organizationId), eq(product.kind, 'stay_night'), eq(product.supplierOrganizationId, organizationId))).limit(1)
  if (!p) throw new BookingError(404, 'Flat not found')
  const [twin] = await db.select({ id: stayUnit.id }).from(stayUnit).where(and(eq(stayUnit.organizationId, organizationId), eq(stayUnit.label, input.label), ne(stayUnit.productId, productId))).limit(1)
  if (twin) throw new BookingError(409, `Another flat is already called ${input.label}.`)
  await db.insert(stayUnit).values({ organizationId, productId, label: input.label, active: input.active, code: newUnitCode() }).onConflictDoUpdate({ target: stayUnit.productId, set: { label: input.label, active: input.active, updatedAt: new Date() } })
  await logAuditEvent({ userId, category: 'catalogue', action: 'in_stay.unit_set', targetType: 'product', targetId: p.slug, details: JSON.stringify({ label: input.label, active: input.active }) })
}

/** A new code: the printed card, and every phone that opened the menu with it, stop at once */
export async function renewUnitCode(organizationId: string, productId: string, userId: string) {
  const [u] = await getAdminDB().update(stayUnit).set({ code: newUnitCode(), codeChangedAt: new Date() }).where(and(eq(stayUnit.productId, productId), eq(stayUnit.organizationId, organizationId))).returning({ label: stayUnit.label })
  if (!u) throw new BookingError(404, 'Flat not found')
  await logAuditEvent({ userId, category: 'catalogue', action: 'in_stay.code_changed', targetType: 'stay_unit', targetId: u.label })
}

/** Puts a thing on the menu: not at all, as well as on the site, or only in the flats (then no public page, plan or API shows it) */
export async function setOnMenu(organizationId: string, productId: string, inStay: 'no' | 'also' | 'only', userId: string) {
  const db = getAdminDB()
  const [p] = await db.select().from(product).where(and(eq(product.id, productId), eq(product.organizationId, organizationId), ne(product.kind, 'stay_night'))).limit(1)
  if (!p) throw new BookingError(404, 'Not found')
  const why = inStay === 'no' ? null : menuProblem(p)
  if (why) throw new BookingError(409, `${p.name} can't go on the menu: ${why.toLowerCase()}.`)
  if (inStay === 'only') {
    const [t] = await db.select({ name: theme.name }).from(theme).where(and(ne(theme.status, 'hidden'), sql`exists (select 1 from jsonb_array_elements(${theme.defaultBundle}) s where s->>'product' = ${p.slug})`)).limit(1)
    if (t) throw new BookingError(409, `${p.name} is part of ${t.name}, so it has to stay on the site too.`)
  }
  await db.update(product).set({ inStay }).where(eq(product.id, p.id))
  await logAuditEvent({ userId, category: 'catalogue', action: 'in_stay.menu_set', targetType: 'product', targetId: p.slug, details: JSON.stringify({ from: p.inStay, to: inStay }) })
}
