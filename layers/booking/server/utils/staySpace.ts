import { sql } from 'drizzle-orm'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { addDaysIso, departureKey } from '../../../catalogue/shared/utils/quote'
import { ensureSlots } from './weatherPlans'
import { readChannelNights } from './channelNights'
import { freeSpace, type LockedSlot } from '../../shared/utils/holds'
import { emptySpace, spaceKey, takeNights, takenOn, type StaySpace } from '../../shared/utils/staySpace'

type Db = Pick<ReturnType<typeof getAdminDB>, 'execute' | 'select' | 'insert'>
const list = (ids: string[]) => sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)

/**
 * Whose places don't count as taken: a booking being moved or priced again,
 * or a shared plan's own booking. `heldOnly`: only its holds, not what it has
 * already booked (a payment turning its own holds into places). For the
 * calendars channels read (#65): `soldOnly` leaves out guests still paying,
 * and `feedId` that channel's own nights, which it knows already.
 */
export interface SpaceIgnore { bookingId?: string | null, groupPlanId?: string | null, heldOnly?: boolean, soldOnly?: boolean, feedId?: string | null }

const mineSql = (i: SpaceIgnore) => i.bookingId
  ? sql`h.booking_id = ${i.bookingId}::uuid`
  : i.groupPlanId ? sql`h.booking_id in (select id from booking where group_plan_id = ${i.groupPlanId}::uuid)` : sql`false`

/** Places sold on slot `s`, less the ignored booking's own */
const bookedSql = (i: SpaceIgnore) => sql`(s.booked - ${i.heldOnly ? sql`0` : sql`coalesce((select sum(h.quantity) from hold h where h.slot_id = s.id and h.status = 'converted' and ${mineSql(i)}), 0)`})`
/** Places on slot `s` held by guests still paying, but the ignored booking's own */
const heldSql = (i: SpaceIgnore) => i.soldOnly ? sql`0` : sql`coalesce((select sum(h.quantity) from hold h where h.slot_id = s.id and h.status = 'active' and h.expires_at > now() and not (${mineSql(i)})), 0)`
/** Places taken on slot `s`: booked, plus live holds, less the ignored booking's own */
const takenSql = (i: SpaceIgnore) => sql`(${bookedSql(i)} + ${heldSql(i)})`

/**
 * The slots booking places guests on, with what's sold and held on each (#734,
 * D332): by id once locked (submit, a moved booking), or by product and date
 * for what a guest sees before booking. One read, so the planner, product
 * pages, suggestions and the public API never say anything else than Book would.
 */
export async function readSlots(db: Db, which: { ids: string[] } | { productIds: string[], from: string, to: string }, ignore: SpaceIgnore = {}): Promise<LockedSlot[]> {
  const wanted = 'ids' in which ? which.ids : which.productIds
  if (!wanted.length) return []
  const rows = (await db.execute(sql`
    select s.id, s.product_id, s.on_date::text as on_date, s.start_time, s.capacity, s.closed,
      greatest(0, ${bookedSql(ignore)})::int as booked, ${heldSql(ignore)}::int as held_live
    from slot s
    where ${'ids' in which ? sql`s.id in (${list(wanted)})` : sql`s.product_id in (${list(wanted)}) and s.on_date between ${which.from}::date and ${which.to}::date`}`)).rows as Array<{ id: string, product_id: string, on_date: string, start_time: string, capacity: number, booked: number, closed: boolean, held_live: number }>
  return rows.map(r => ({ id: r.id, productId: r.product_id, onDate: r.on_date, startTime: r.start_time, capacity: r.capacity, booked: Number(r.booked), closed: r.closed, heldLive: Number(r.held_live) }))
}

/**
 * The places left on each departure of these products, `from` to `to`
 * inclusive, as the quote engine reads them (`QuoteStop.free`). A departure
 * with no slot made yet is left out: nothing is sold on it, and the engine
 * counts its schedule's places, as booking does when it makes the slot. Not
 * for stays: a night's rooms are `readStaySpace()`'s.
 */
export async function readDepartures(db: Db, productIds: string[], from: string, to: string, ignore: SpaceIgnore = {}): Promise<Map<string, Record<string, number>>> {
  const out = new Map<string, Record<string, number>>()
  for (const s of await readSlots(db, { productIds, from, to }, ignore)) {
    const mine = out.get(s.productId) ?? {}
    mine[departureKey(s.onDate, s.startTime)] = freeSpace(s)
    out.set(s.productId, mine)
  }
  return out
}

/**
 * What's taken on each night, `from` to `to` inclusive, for the stays named
 * and every room that shares their space (#274, D314). The one place this is
 * worked out: quotes, the Stays door, suggestions, the public API, submit,
 * late payments, moves, weather changes and the calendars we give channels
 * all read it here. A night taken on Airbnb, Booking.com or another channel
 * (#65, D316) is a room taken like one sold here. Products not priced by the
 * night are left out: their departures share nothing.
 */
export async function readStaySpace(db: Db, productIds: string[], from: string, to: string, ignore: SpaceIgnore = {}): Promise<StaySpace> {
  const space = emptySpace()
  if (!productIds.length) return space
  const kin = (await db.execute(sql`
    select p.id, p.part_of_product_id as whole, p.id in (${list(productIds)}) as asked
    from product p
    where p.price_basis = 'night' and (
      p.id in (${list(productIds)})
      or p.part_of_product_id in (${list(productIds)})
      or p.id in (select x.part_of_product_id from product x where x.id in (${list(productIds)}))
    )`)).rows as Array<{ id: string, whole: string | null, asked: boolean }>
  if (!kin.length) return space
  for (const p of kin) if (p.asked) space.kin.set(p.id, { whole: p.whole, parts: kin.filter(x => x.whole === p.id).map(x => x.id) })
  // Every slot of the night counts, whatever its check-in time: a changed check-in leaves the old slot holding its bookings
  const rows = (await db.execute(sql`
    select s.product_id, s.on_date::text as on_date, sum(${takenSql(ignore)})::int as taken
    from slot s
    where s.product_id in (${list(kin.map(p => p.id))}) and s.on_date between ${from}::date and ${to}::date
    group by s.product_id, s.on_date`)).rows as Array<{ product_id: string, on_date: string, taken: number }>
  for (const r of rows) if (Number(r.taken) > 0) space.taken.set(spaceKey(r.product_id, r.on_date), Number(r.taken))
  const closed = new Map<string, number>()
  const add = (m: Map<string, number>, key: string) => m.set(key, (m.get(key) ?? 0) + 1)
  for (const n of await readChannelNights(db, kin.map(p => p.id), from, to)) {
    if (n.feedId === ignore.feedId || n.echo) continue
    if (n.kind !== 'closed') add(space.taken, spaceKey(n.productId, n.onDate))
    else if (n.closedCounts) add(closed, spaceKey(n.productId, n.onDate))
  }
  if (closed.size) space.closed = closed
  return space
}

/**
 * Locks what a sale touches: first each stay's space, night by night (the
 * whole and its parts share one lock, #274), then the slots in id order.
 * Whoever sells any of them waits here, so a whole and its part can never
 * both be sold. The space has a lock of its own because a room's slot for
 * the night may not be made yet, and a row that isn't there can't be locked.
 * Always spaces before slots, each in one order, so nobody waits in a circle.
 * Read what's taken after this, in the same transaction.
 */
export async function lockSlotsAndKin(tx: Db, slotIds: string[]) {
  if (!slotIds.length) return
  const spaces = (await tx.execute(sql`
    select distinct coalesce(p.part_of_product_id, p.id)::text || ' ' || s.on_date::text as key
    from slot s join product p on p.id = s.product_id and p.price_basis = 'night'
    where s.id in (${list(slotIds)}) order by 1`)).rows as Array<{ key: string }>
  for (const { key } of spaces) await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`stay-space:${key}`}, 0))`)
  await tx.execute(sql`select id from slot where id in (${list(slotIds)}) order by id for update`)
}

/**
 * Whether places fit on slots already locked by `lockSlotsAndKin()`: a
 * departure against its own count, a stay's night against everything that
 * shares its space. The needs are taken one after another, so two in one
 * booking can't both have the last of a space they share.
 */
export async function placesFit(tx: Db, needs: Array<{ slotId: string, quantity: number }>, ignore: SpaceIgnore = {}): Promise<boolean> {
  if (!needs.length) return true
  const ids = [...new Set(needs.map(n => n.slotId))]
  const slots = (await tx.execute(sql`
    select s.id, s.product_id, s.on_date::text as on_date, s.capacity, s.closed, p.price_basis = 'night' as night, ${takenSql(ignore)}::int as taken
    from slot s join product p on p.id = s.product_id where s.id in (${list(ids)})`)).rows as Array<{ id: string, product_id: string, on_date: string, capacity: number, closed: boolean, night: boolean, taken: number }>
  const nights = slots.filter(s => s.night)
  const dates = nights.map(s => s.on_date).sort()
  let space = nights.length ? await readStaySpace(tx, [...new Set(nights.map(s => s.product_id))], dates[0]!, dates.at(-1)!, ignore) : emptySpace()
  const used = new Map<string, number>()
  for (const n of needs) {
    const s = slots.find(x => x.id === n.slotId)
    if (!s || s.closed) return false
    const taken = s.night ? takenOn(space, s.product_id, s.on_date) : Number(s.taken) + (used.get(s.id) ?? 0)
    if (s.capacity - taken < n.quantity) return false
    if (s.night) space = takeNights(space, s.product_id, [s.on_date], n.quantity)
    else used.set(s.id, (used.get(s.id) ?? 0) + n.quantity)
  }
  return true
}

/** The slot a stay's night is sold on: the open one, whatever its check-in time; null when it has none */
export async function nightSlot(db: Db, productId: string, date: string): Promise<string | null> {
  const [r] = (await db.execute(sql`select id from slot where product_id = ${productId}::uuid and on_date = ${date}::date order by closed, start_time limit 1`)).rows as Array<{ id: string }>
  return r?.id ?? null
}

/** The departure a day's stop is on: the one at its time, or the day's only one still run (a time taken away keeps its slot, closed), or its only one; null when it has none, or several and nobody said which */
async function departureSlot(db: Db, productId: string, date: string, time: string | null): Promise<string | null> {
  const all = (await db.execute(sql`select id, start_time, closed from slot where product_id = ${productId}::uuid and on_date = ${date}::date`)).rows as Array<{ id: string, start_time: string, closed: boolean }>
  const open = all.filter(s => !s.closed)
  return (all.find(s => s.start_time && s.start_time === time) ?? (open.length === 1 ? open[0] : all.length === 1 ? all[0] : null))?.id ?? null
}

/**
 * A quote holds nothing (D80, D221), so when it's paid (or confirmed on
 * credit) it takes its places here: each line that never had a hold gets its
 * stay's rooms booked on every night it covers (#274), or its people on its
 * departure (#1355, D525). The host agreed them when quoting, so while the
 * quote stands a night or a departure already sold or closed is counted all
 * the same, and nobody else can buy what it took. Two things need the room to
 * be there, and the answer is false, with nothing taken, when it isn't: a
 * quote that has run out (that agreement is over), and a public hunt's
 * day, which never passes its most and stays closed once the hunt has left it
 * (D517). A night the stay has no slot on
 * is left out; so is a departure nobody can name: none that day, or several
 * and no time on the line.
 */
export async function takeQuotedNights(tx: Db, bookingId: string): Promise<boolean> {
  const lines = (await tx.execute(sql`
    select l.id, l.organization_id, l.product_id, l.on_date::text as from_date, l.price_basis = 'night' as night,
      case when l.arrival is null then l.start_time end as start_time,
      greatest(1, coalesce(b.nights, 1) - l.day) as nights, l.units, b.status = 'expired' as late,
      exists (select 1 from hunt_ticket t where t.product_id = l.product_id and l.on_date in (t.on_date, t.moved_from)) as most
    from booking_line l join booking b on b.id = l.booking_id
    where l.booking_id = ${bookingId}::uuid and l.product_id is not null and l.units is distinct from 0 and (l.price_basis = 'night' or l.units is not null) and l.status not in ('cancelled', 'declined')
      and not exists (select 1 from hold h where h.booking_line_id = l.id)`)).rows as Array<{ id: string, organization_id: string, product_id: string, from_date: string, night: boolean, start_time: string | null, nights: number, units: number | null, late: boolean, most: boolean }>
  const needs: Array<{ line: typeof lines[number], slotId: string, quantity: number }> = []
  for (const line of lines) {
    const nights = line.night ? Number(line.nights) : 1
    for (let n = 0; n < nights; n++) {
      const date = addDaysIso(line.from_date, n)
      await ensureSlots(line.product_id, date, tx)
      const slotId = line.night ? await nightSlot(tx, line.product_id, date) : await departureSlot(tx, line.product_id, date, line.start_time)
      if (slotId) needs.push({ line, slotId, quantity: Math.max(1, Math.round((line.units ?? nights) / nights)) })
    }
  }
  if (!needs.length) return true
  await lockSlotsAndKin(tx, [...new Set(needs.map(n => n.slotId))])
  if (!await placesFit(tx, lines[0]!.late ? needs : needs.filter(n => n.line.most))) return false
  for (const n of needs) {
    await tx.execute(sql`insert into hold (id, organization_id, booking_id, booking_line_id, slot_id, quantity, expires_at, status)
      values (gen_random_uuid(), ${n.line.organization_id}::uuid, ${bookingId}::uuid, ${n.line.id}::uuid, ${n.slotId}::uuid, ${n.quantity}, now(), 'converted')`)
    await tx.execute(sql`update slot set booked = booked + ${n.quantity}, updated_at = now() where id = ${n.slotId}::uuid`)
  }
  return true
}
