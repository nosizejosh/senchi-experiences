/**
 * A stay's in-stay orders when staff change its dates (#793, D366). Each thing
 * still to do moves by as many days as the stay, at the price paid, where the
 * menu offers it at that time with room; the others come off the booking and
 * are owed back in full, as a thing the host can't do is (D312). Nothing moves
 * once something is done or on its way, or when the host has set it so.
 * `planMove()` asks what would happen, `moveBooking()` saves it under its lock.
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { booking, bookingLine, stayOrder, stayOrderItem, stayUnit } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { addDaysIso } from '../../../catalogue/shared/utils/quote'
import { freeSpace } from '../../shared/utils/holds'
import { forPeople, stayWindow } from '../../shared/utils/inStay'
import { IN_STAY_RULES } from '../../shared/utils/inStayRules'
import { daysBetween } from '../../shared/utils/payouts'
import { raiseAttention } from './attention'
import { refundItem } from './inStayHost'
import { offeredSlots, tellHostChange, tellPartnerMoved, tellPartnerRefused } from './inStayOrders'
import { readSlots } from './staySpace'
import { BookingError } from './submitBooking'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Item = typeof stayOrderItem.$inferSelect
type LineRow = typeof bookingLine.$inferSelect

export interface OrdersMove {
  /** Move with the stay; `scheduled`: it takes places on the new day */
  going: Array<{ item: Item, to: string, scheduled: boolean }>
  /** Come off, and go back in full */
  off: Item[]
}
const words = (i: Item) => forPeople(i.label, i.priceBasis, i.people)

/** A booking's paid things, as they are now */
const paidItems = (db: Db | Tx, bookingId: string) => db.select({ i: stayOrderItem, unitProduct: stayUnit.productId }).from(stayOrderItem)
  .innerJoin(stayOrder, eq(stayOrder.id, stayOrderItem.orderId)).innerJoin(stayUnit, eq(stayUnit.id, stayOrder.unitId))
  .where(and(eq(stayOrderItem.bookingId, bookingId), eq(stayOrder.status, 'paid'))).orderBy(asc(stayOrderItem.onDate), asc(stayOrderItem.startTime), asc(stayOrderItem.id))

/** Places the trip's own stops take on the new day: `movePlaces()` gives them theirs first */
export type StopPlaces = Array<{ productId: string, date: string, time: string, quantity: number }>

/** What happens to a stay's orders if it moves to `date`; throws where they stop the move */
export async function planOrders(b: typeof booking.$inferSelect, stops: LineRow[], date: string, taken: StopPlaces, now = new Date()): Promise<OrdersMove> {
  const db = getAdminDB()
  const [paying] = await db.select({ id: stayOrder.id }).from(stayOrder).where(and(eq(stayOrder.bookingId, b.id), eq(stayOrder.status, 'awaiting_payment'))).limit(1)
  if (paying) throw new BookingError(409, 'The guest is paying for something they ordered in the flat. Wait until it\'s paid, or its time to pay runs out.')
  const items = (await paidItems(db, b.id)).filter(x => x.i.status !== 'cant')
  if (!items.length) return { going: [], off: [] }
  const served = items.filter(x => x.i.status === 'done' || x.i.status === 'on_way')
  if (served.length) throw new BookingError(409, `The stay has begun: ${served.map(x => `${words(x.i)} is ${x.i.status === 'done' ? 'done' : 'on its way'}`).join(', ')}. So its day can't change here. Settle it with the guest.`)
  if ((await rulesNow(IN_STAY_RULES, b.organizationId)).stayMoves === 'refuse') throw new BookingError(409, 'This guest has ordered in the flat, and your booking rules keep such a stay on its days (Settings → Booking rules, In-stay ordering).')
  const days = daysBetween(b.onDate, date)
  // The same stay, on its new days
  const moved = stops.map(l => ({ productId: l.productId, status: l.status, onDate: addDaysIso(l.onDate, days) }))
  const out: OrdersMove = { going: [], off: [] }
  const left = new Map<string, number>()
  for (const { i, unitProduct } of items) {
    const to = addDaysIso(i.onDate, days)
    const w = stayWindow(moved, unitProduct, { date, nights: b.nights })
    // On the menu at that time, in time and open; how many places it has is counted here, since this booking's own don't stand in its way
    const menu = w ? await offeredSlots(b.organizationId, { b, ...w, lineId: '' }, i.productSlug, 0, { date: to, time: i.startTime }, now) : { offered: false, scheduled: false }
    let fits = menu.offered
    if (fits && menu.scheduled) {
      const key = `${i.productId} ${to} ${i.startTime}`
      if (!left.has(key)) for (const s of await readSlots(db, { productIds: [i.productId], from: to, to }, { bookingId: b.id })) left.set(`${s.productId} ${s.onDate} ${s.startTime}`, freeSpace(s) - taken.filter(t => t.productId === s.productId && t.date === s.onDate && t.time === s.startTime).reduce((n, t) => n + t.quantity, 0))
      fits = (left.get(key) ?? 0) >= i.units
      if (fits) left.set(key, left.get(key)! - i.units)
    }
    if (fits) out.going.push({ item: i, to, scheduled: menu.scheduled })
    else out.off.push(i)
  }
  return out
}

/** The box's lines: what moves, and what is cancelled and refunded */
export const ordersPreview = (o: OrdersMove) => ({
  going: o.going.map(g => ({ label: words(g.item), from: g.item.onDate, to: g.to, time: g.item.startTime })),
  off: o.off.map(i => ({ id: i.id, label: words(i), date: i.onDate, time: i.startTime, amountPesewas: i.amountPesewas }))
})

/** Under the booking's lock: the orders are still as planned, each locked, and one let go unpaid can no longer come back for the old days */
export async function lockOrders(tx: Tx, bookingId: string, plan: OrdersMove) {
  await tx.execute(sql`select id from stay_order_item where booking_id = ${bookingId}::uuid order by id for update`)
  const sign = (list: Item[]) => list.filter(i => i.status !== 'cant').map(i => `${i.id} ${i.status} ${i.onDate} ${i.startTime}`).sort().join()
  const [paying] = await tx.select({ id: stayOrder.id }).from(stayOrder).where(and(eq(stayOrder.bookingId, bookingId), eq(stayOrder.status, 'awaiting_payment'))).limit(1)
  if (paying || sign((await paidItems(tx, bookingId)).map(x => x.i)) !== sign([...plan.going.map(g => g.item), ...plan.off])) throw new BookingError(409, 'The guest\'s orders changed while you were moving the stay. Open it again and retry.')
  // Paid at Paystack in time and told to us late, it would join the booking on days that aren't its any more: it goes back instead
  await tx.update(stayOrder).set({ endedReason: 'replaced' }).where(and(eq(stayOrder.bookingId, bookingId), eq(stayOrder.status, 'ended'), eq(stayOrder.endedReason, 'unpaid')))
}

/** Saves it, after `movePlaces()` moved the places: what goes is new again for the host, as when a guest moves it (D338); what comes off is owed back */
export async function saveOrders(tx: Tx, plan: OrdersMove, now: Date) {
  for (const g of plan.going) {
    await tx.update(stayOrderItem).set({ onDate: g.to, status: 'new', statusAt: null, movedAt: now }).where(eq(stayOrderItem.id, g.item.id))
    await tx.update(bookingLine).set({ onDate: g.to }).where(eq(bookingLine.id, g.item.bookingLineId!))
  }
  if (plan.going.length) await tx.update(stayOrder).set({ lateToldAt: null }).where(inArray(stayOrder.id, plan.going.map(g => g.item.orderId)))
  for (const i of plan.off) {
    await tx.update(stayOrderItem).set({ status: 'cant', cantReason: 'other', statusAt: now, stayMovedAt: now }).where(eq(stayOrderItem.id, i.id))
    await tx.update(bookingLine).set({ status: 'declined' }).where(eq(bookingLine.id, i.bookingLineId!))
  }
}

/** Whether an item's money is on its way without us: its own refund, or the cancelled booking's */
async function goneBack(itemId: string): Promise<boolean> {
  const [i] = await getAdminDB().select({ refundId: stayOrderItem.refundId, status: booking.status }).from(stayOrderItem).innerJoin(booking, eq(booking.id, stayOrderItem.bookingId)).where(eq(stayOrderItem.id, itemId)).limit(1)
  return !!i && (!!i.refundId || i.status === 'cancelled' || i.status === 'refunded')
}

/**
 * After the move is saved: each thing that came off is refunded, by the path
 * of the host's no (`refundItem()`, D312), at once when whoever moved the stay
 * has two-step sign-in, else owed, in red on Today and raised to 82Brands. A
 * stop in between leaves it owed. Then the host's phones and the partners hear.
 */
export async function settleOrders(plan: OrdersMove, by: { organizationId: string, code: string, userId: string, mayRefund: boolean }, now: Date): Promise<'none' | 'sent' | 'owed' | 'unclear'> {
  const seen = new Set<'sent' | 'owed' | 'unclear'>()
  for (const i of plan.off) {
    let state: 'sent' | 'owed' | 'unclear' = 'owed'
    if (by.mayRefund) {
      try {
        await refundItem(by.organizationId, i.id, { userId: by.userId })
        state = 'sent'
      }
      catch (err) {
        if ((err as { statusCode?: number }).statusCode === 502) state = 'unclear'
        // Someone sent it from Today, or cancelled the booking, in between: it is on its way already
        else if (await goneBack(i.id)) state = 'sent'
        else console.error(`[in-stay] Refund for ${by.code} did not start: ${String((err as Error).message).slice(0, 160)}`)
      }
    }
    if (state === 'owed') await raiseAttention({ kind: 'refund_not_started', key: `in_stay_cant:${i.id}`, bookingCode: by.code, amountPesewas: i.amountPesewas, detail: `The stay moved to days "${i.label}" isn't offered on, so ${(i.amountPesewas / 100).toFixed(2)} cedis is owed back to the guest. An owner or admin of the host sends it from Today, with two-step sign-in.` })
    seen.add(state)
  }
  const quietly = (p: Promise<unknown>) => p.catch(err => console.error('[in-stay] Could not tell about a moved stay:', String((err as Error).message).slice(0, 160)))
  for (const i of plan.off) {
    await quietly(tellHostChange(i.id, 'stay_moved', now))
    await quietly(tellPartnerRefused(i.bookingLineId!, now))
  }
  for (const g of plan.going) {
    await quietly(tellHostChange(g.item.id, 'moved', now))
    await quietly(tellPartnerMoved(g.item.bookingLineId!, now, now, true))
  }
  return !seen.size ? 'none' : seen.has('unclear') ? 'unclear' : seen.has('owed') ? 'owed' : 'sent'
}
