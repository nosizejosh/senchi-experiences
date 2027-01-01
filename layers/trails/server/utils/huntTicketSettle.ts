import { and, asc, eq, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm'
import { booking, bookingLine, hunt, huntSponsor, huntTicket, huntTicketBooking, moneyAttention, product, scheduleException, scheduleRule, slot } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { MessageRetry, notifyGuest, reached } from '~~/server/utils/notify'
import { gsmText } from '~~/server/utils/sms'
import { trace } from '../../../activity/server/utils/trace'
import { raiseAttention } from '../../../booking/server/utils/attention'
import { bookingToken } from '../../../booking/server/utils/bookingLink'
import { cancelBooking } from '../../../booking/server/utils/cancelBooking'
import { moveBooking } from '../../../booking/server/utils/moveBooking'
import { linkKeep } from '../../../booking/server/utils/retentionPeriods'
import { lockSlotsAndKin } from '../../../booking/server/utils/staySpace'
import { clearPublicCaches } from '../../../catalogue/server/utils/publicCache'
import { queueSlotSync, syncSlots } from '../../../catalogue/server/utils/slotSync'
import { weekday } from '../../../catalogue/shared/utils/quote'
import { CANCELLABLE } from '../../../booking/shared/utils/cancel'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { logLedger } from '../../../messaging/server/utils/notices'
import { bookingSuffix } from '../../../messaging/shared/utils/guestMessages'
import { template } from '../../../messaging/shared/utils/templates'
import { decideAt, startsAt, ticketNews, ticketVerdict, type IfShort, type TicketNews } from '../../shared/utils/huntTicket'
import { HUNT_TICKET_RULES, type HuntTicketRules } from '../../shared/utils/huntTicketRules'

/**
 * The cutoff (#1114, D517): counted once, under locks on the hunt and its
 * day's places, so nobody pays between the count and what follows it. Too few
 * and the day closes; then each booking is written down as one to move or
 * refund, and the job goes through them with the booking layer's own functions
 * (`moveBooking()`, `cancelBooking()`), one at a time. A server that stops
 * goes on from the list. What it can't do, it hands to a person.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export type TicketRow = typeof huntTicket.$inferSelect
type TodoRow = typeof huntTicketBooking.$inferSelect

/** After this many tries at one booking a person does it */
const TRIES = 5
/** A message refused this long is one a person makes */
const GIVE_UP_MS = 86_400_000

/** Its one departure: the day's places are the most it takes, and booking reads them as any other (`readSlots()`) */
export const departure = (t: Pick<TicketRow, 'organizationId' | 'productId' | 'starts' | 'most'>, date: string) => ({ organizationId: t.organizationId, productId: t.productId, daysOfWeek: [weekday(date)], startTimes: [t.starts], capacityPerSlot: t.most, validFrom: date, validTo: date })

/** Makes the slots and the public pages follow at once; the worker, or the nightly run, if that fails */
export async function slotsFollow(productId: string) {
  await syncSlots([productId]).catch(() => queueSlotSync(productId))
  await clearPublicCaches()
}

/**
 * Players with a ticket paid for, in part or whole, and places somebody is
 * paying for now. Counted from the bookings, not the places: a group priced by
 * hand before #1355 took none (`takeQuotedNights()`). Someone a person still has to move
 * from the first day has paid too, so the second count has them; somebody who
 * asked for their money back after a move has no ticket any more.
 */
export async function ticketCounts(db: Pick<Db, 'execute'>, t: Pick<TicketRow, 'id' | 'productId' | 'onDate'>): Promise<{ sold: number, held: number }> {
  const [r] = (await db.execute(sql`
    select
      (select coalesce(sum(coalesce(l.units, l.guests, b.guests)), 0)::int from booking_line l join booking b on b.id = l.booking_id
        where l.product_id = ${t.productId}::uuid and l.status not in ('cancelled', 'declined') and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed')
          and not exists (select 1 from hunt_ticket_booking y where y.ticket_id = ${t.id}::uuid and y.booking_id = b.id and y.asked_back_at is not null)
          and (l.on_date = ${t.onDate}::date or exists (select 1 from hunt_ticket_booking x where x.ticket_id = ${t.id}::uuid and x.booking_id = b.id and x.to_do = 'move' and x.state = 'raised' and x.from_date = l.on_date))) as sold,
      (select coalesce(sum(h.quantity), 0)::int from hold h join slot s on s.id = h.slot_id
        where s.product_id = ${t.productId}::uuid and s.on_date = ${t.onDate}::date and h.status = 'active' and h.expires_at > now()) as held`)).rows as Array<{ sold: number, held: number }>
  return { sold: Number(r!.sold), held: Number(r!.held) }
}

/** The day's places, locked: a booking being made or paid for waits, and then finds the day as we leave it */
export async function lockDay(tx: Tx, t: Pick<TicketRow, 'productId' | 'onDate'>) {
  const slots = await tx.select({ id: slot.id }).from(slot).where(and(eq(slot.productId, t.productId), eq(slot.onDate, t.onDate)))
  if (slots.length) await lockSlotsAndKin(tx, slots.map(s => s.id).sort())
}

/**
 * Lowers the most the day takes, in the caller's transaction, which holds the
 * ticket's row and the day (`lockDay()`): once the hunt is opened, no more can
 * buy than its marshals and its teams can take (#1336). `players` have a
 * ticket or are paying for one; a group priced by hand may have paid without
 * taking the day's places, so those come off too. A day a host closed stays
 * closed.
 */
export async function capDay(tx: Tx, t: TicketRow, most: number, players: number) {
  const [day] = await tx.select({ taken: sql<number>`coalesce(sum(${slot.booked} + ${slot.held}), 0)::int` }).from(slot).where(and(eq(slot.productId, t.productId), eq(slot.onDate, t.onDate)))
  const places = most - Math.max(0, players - Number(day?.taken ?? 0))
  if (places >= t.most) return
  await tx.insert(scheduleException).values({ organizationId: t.organizationId, productId: t.productId, onDate: t.onDate, closed: false, capacity: places, note: 'What the hunt\'s marshals and teams can take' })
    .onConflictDoUpdate({ target: [scheduleException.productId, scheduleException.onDate], set: { capacity: places } })
  await tx.update(slot).set({ capacity: places }).where(and(eq(slot.productId, t.productId), eq(slot.onDate, t.onDate)))
}

/**
 * Closes the day in the caller's transaction, which holds the ticket's row,
 * as a host closes a date. Its start times stay: a product with none can be
 * asked for on any day. Moving, the second day opens in the same step.
 */
export async function closeDay(tx: Tx, t: TicketRow, how: IfShort, sold: number, calledOff: string | null) {
  await lockDay(tx, t)
  const shut = { closed: true, capacity: null, closedByOrganizationId: null, note: calledOff ? 'The hunt was called off' : 'Too few players for the hunt' }
  await tx.insert(scheduleException).values({ organizationId: t.organizationId, productId: t.productId, onDate: t.onDate, ...shut }).onConflictDoUpdate({ target: [scheduleException.productId, scheduleException.onDate], set: shut })
  await tx.update(slot).set({ closed: true }).where(and(eq(slot.productId, t.productId), eq(slot.onDate, t.onDate)))
  if (how === 'move') await tx.insert(scheduleRule).values(departure(t, t.moveTo!))
  await tx.update(huntTicket).set({ status: how === 'move' ? 'moving' : 'refunding', soldThen: sold, decidedAt: new Date(), calledOff }).where(eq(huntTicket.id, t.id))
}

/**
 * Writes down every booking still on the day that closed. Apart from closing
 * it: a row here takes its booking's lock, and a payment landing holds that
 * while it waits for the day's places. No booking is made after the day
 * closes, so one pass finds them all. One not paid for yet, or a group whose
 * shares aren't all in, is refunded and never moved: it has no ticket.
 */
const listBookings = (t: TicketRow) => getAdminDB().execute(sql`
  insert into hunt_ticket_booking (id, ticket_id, booking_id, to_do, from_date, paid)
  select gen_random_uuid(), ${t.id}::uuid, x.id, case when x.paid and x.status <> 'awaiting_payment' then ${t.status === 'moving' ? 'move' : 'refund'} else 'refund' end, ${t.onDate}::date, x.paid from (
    select b.id, b.status, (b.on_credit_at is not null or exists (select 1 from payment p where p.booking_id = b.id and p.status = 'success')) as paid
    from booking b where b.status = any(${sql.param([...CANCELLABLE])}::text[])
      and exists (select 1 from booking_line l where l.booking_id = b.id and l.product_id = ${t.productId}::uuid and l.on_date = ${t.onDate}::date and l.status not in ('cancelled', 'declined'))
  ) x on conflict do nothing`)

/** One hunt whose cutoff has come */
async function decide(id: string, now: Date): Promise<string | null> {
  const done = await getAdminDB().transaction(async (tx) => {
    const [t] = await tx.select().from(huntTicket).where(eq(huntTicket.id, id)).for('update')
    if (!t || t.status !== 'on_sale') return null
    await lockDay(tx, t)
    const { sold, held } = await ticketCounts(tx, t)
    const v = ticketVerdict({ least: t.least, decideAt: t.decideAt, startsAt: startsAt(t.onDate, t.starts), sold, held, graceMinutes: (t.rules as HuntTicketRules).graceMinutes }, now)
    if (v === 'wait') return null
    if (v === 'short') await closeDay(tx, t, t.ifShort, sold, null)
    else await tx.update(huntTicket).set({ status: 'going', soldThen: sold, decidedAt: now }).where(eq(huntTicket.id, t.id))
    // Written down with the decision: once it says `going`, no later run looks at it again
    if (v === 'late') await tx.insert(moneyAttention).values({ kind: 'refund_not_started', dedupeKey: `hunt_ticket_late:${t.id}`, detail: `A hunt on ${t.onDate} had ${sold} of the ${t.least} players it needed and wasn't decided before it started. If it didn't go ahead, cancel each booking with a full refund.` }).onConflictDoNothing({ target: moneyAttention.dedupeKey })
    return { t, v, sold }
  })
  if (!done) return null
  const { t, v, sold } = done
  await slotsFollow(t.productId)
  const facts = { onDate: t.onDate, players: sold, least: t.least }
  await trace(v === 'short' ? { action: 'hunt_ticket.short', subject: { type: 'hunt_ticket', id }, facts: { ...facts, method: t.ifShort } } : { action: 'hunt_ticket.going', subject: { type: 'hunt_ticket', id }, facts: { ...facts, ...(v === 'late' ? { late: true } : {}) } })
  return `${v}, ${sold} of ${t.least}`
}

/** Hands one booking to a person, and only then calls it dealt with: `raiseAttention()` never says whether it worked */
async function byHand(t: TicketRow, row: TodoRow, code: string, owedPesewas: number | null, why: string): Promise<void> {
  const key = `hunt_ticket:${row.id}`
  await raiseAttention({ kind: 'refund_not_started', key, bookingCode: code, amountPesewas: owedPesewas, detail: `The hunt on ${row.fromDate} ${t.calledOff ? 'was called off' : 'had too few players'}, and this booking ${row.toDo === 'move' ? `is to move to ${t.moveTo}` : 'is to be refunded for it'}. The site didn't: ${why} Do it on the booking, and tell the guest.` })
  const db = getAdminDB()
  if (!await db.$count(moneyAttention, eq(moneyAttention.dedupeKey, key))) return
  // They tell the guest themselves
  await db.update(huntTicketBooking).set({ state: 'raised', doneAt: new Date(), toldAt: new Date() }).where(and(eq(huntTicketBooking.id, row.id), eq(huntTicketBooking.state, 'due')))
}

/** Moves or refunds one booking. Run twice, it does nothing twice: the booking itself says whether it was done */
async function settleOne(t: TicketRow, row: TodoRow): Promise<void> {
  const db = getAdminDB()
  const done = (told: boolean) => db.update(huntTicketBooking).set({ state: 'done', doneAt: new Date(), ...(told ? { toldAt: new Date() } : {}) }).where(eq(huntTicketBooking.id, row.id))
  const [b] = await db.select().from(booking).where(eq(booking.id, row.bookingId)).limit(1)
  if (!b) return void await done(true)
  const lines = (await db.select().from(bookingLine).where(eq(bookingLine.bookingId, b.id))).filter(l => !['cancelled', 'declined'].includes(l.status))
  // Ended already: by us, when an earlier run stopped before writing it down; or by the guest or staff meanwhile, and then there is nothing to say
  if (!CANCELLABLE.has(b.status)) return void await done(!(row.tries > 0 && row.toDo === 'refund' && b.cancelReason === 'full_refund'))
  if (row.toDo === 'move' && b.onDate === t.moveTo) return void await done(row.tries === 0)
  const ours = lines.filter(l => l.productId === t.productId && l.onDate === row.fromDate)
  if (!ours.length) return void await done(true)
  const owed = row.paid ? ours.reduce((n, l) => n + (l.amountPesewas ?? 0), 0) : null
  // A trip with a stay or another stop in it isn't ours to cancel or move for one hunt
  if (lines.length > ours.length) return await byHand(t, row, b.code, owed, 'it has other stops, which stand.')
  // A company's bank transfers aren't Paystack's to send back, and one that hasn't paid is owed nothing: Finance settles it
  if (b.onCreditAt) return await byHand(t, row, b.code, owed, 'it is on a company\'s credit, so its money and its invoice are settled by hand.')
  await db.update(huntTicketBooking).set({ tries: row.tries + 1, triedAt: new Date() }).where(eq(huntTicketBooking.id, row.id))
  try {
    if (row.toDo === 'move') await moveBooking(b.organizationId, b.code, { date: t.moveTo!, keepPrice: true, partnersAgreed: true, reason: 'Too few players by the cutoff: moved to the second day, as its page said' }, { mayRefund: false })
    else await cancelBooking(b.code, { why: 'full_refund', organizationId: b.organizationId })
  }
  catch (err) {
    // Our own refusals are plain words; anything else stays in the log
    const said = (err as { statusCode?: number }).statusCode ? (err as Error).message : 'it failed each time it tried.'
    console.error(`[hunt-tickets] ${b.code} not ${row.toDo === 'move' ? 'moved' : 'refunded'}: ${String((err as Error).message).split('\n')[0]!.slice(0, 160)}`)
    if (row.tries + 1 >= TRIES) await byHand(t, row, b.code, owed, said)
    return
  }
  await done(false)
}

type Told = Pick<typeof booking.$inferSelect, 'id' | 'code' | 'onDate' | 'contactEmail' | 'contactPhone'>
/** Every message to a ticket holder goes here: to the booking's own contact and nobody else, once a channel for each `subject`. One that reached nobody, by a refusal or for want of a setting, throws to be tried again */
async function writeTo(b: Told, subject: string, idempotencyKey: string, news: Omit<TicketNews, 'code' | 'brand' | 'link'>): Promise<void> {
  const r = receiptSettings()
  const link = `${r.base}/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, b.onDate, await linkKeep()))}`
  const n = ticketNews({ ...news, code: b.code, brand: r.brand, link })
  const target = { bookingId: b.id, code: b.code, audience: 'guest' as const, kind: 'hunt_ticket' as const, subject }
  const smsMissing = r.missing.filter(x => x !== 'NUXT_APP_NOTIFY_EMAIL')
  const { outcomes, summary } = await notifyGuest({
    kind: target.kind, subject,
    booking: { id: b.id, code: b.code, contactEmail: b.contactEmail, contactPhone: b.contactPhone }, payer: { isOrganiser: true, email: null, phone: null }, ledger: logLedger(target),
    content: {
      // Until Meta has approved it, or with WhatsApp off, the text goes
      whatsapp: () => r.missing.includes('NUXT_APP_URL') ? null : template('hunt_news', [b.code, n.line], { link: bookingSuffix(link) }),
      sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(n.sms), label: `hunt_ticket for ${b.code}` },
      email: () => r.missing.length ? { missing: r.missing } : { subject: n.subject, text: n.text, from: `${r.brand.name} <${r.from}>`, idempotencyKey }
    }
  })
  if (!Object.values(outcomes).some(reached)) throw new MessageRetry(`${summary}; nobody reached`, outcomes)
}

/** Tells one ticket holder what became of a booking that was gone through */
async function tellOne(t: TicketRow, row: TodoRow, title: string, now: Date): Promise<void> {
  const db = getAdminDB()
  const told = () => db.update(huntTicketBooking).set({ toldAt: new Date() }).where(eq(huntTicketBooking.id, row.id))
  const [b] = await db.select().from(booking).where(eq(booking.id, row.bookingId)).limit(1)
  // Forgotten, or changed again by somebody since: these words are no longer true, or have nobody to go to
  if (!b || b.forgottenAt || (row.toDo === 'move' ? !CANCELLABLE.has(b.status) : b.cancelReason !== 'full_refund')) return void await told()
  const moved = row.toDo === 'move'
  const day = moved ? b.onDate : null
  try {
    await writeTo(b, row.id, `hunt-ticket-${row.id}`, { what: moved ? 'moved' : row.paid ? 'refunded' : 'unpaid', title, date: row.fromDate, from: t.starts, moveTo: day, until: day ? decideAt(day, t.starts, (t.rules as HuntTicketRules).cutoffHours) : null, calledOff: t.calledOff })
    await told()
  }
  catch (err) {
    if (!(err instanceof MessageRetry)) throw err
    if (now.getTime() - row.doneAt!.getTime() < GIVE_UP_MS) return
    const key = `untold:hunt_ticket:${row.id}`
    await raiseAttention({ kind: 'notice_failed', key, bookingCode: b.code, detail: `The guest hasn't been told that their hunt on ${row.fromDate} ${moved ? `moved to ${b.onDate}` : 'is off and their money goes back'}: no message went for a day. Ring them.` })
    if (await db.$count(moneyAttention, eq(moneyAttention.dedupeKey, key))) await told()
  }
}

/**
 * It goes ahead: everyone who had paid by then is told, as its page promised
 * ("whichever way it goes"), with the way to the lobby. The message log says
 * who has been, so a run that stops half way tells nobody twice, and one that
 * can't be told never stops the next. After a day of trying, or six hours
 * before the start, a person rings whoever no channel reached. Once it has
 * started there is nothing to say.
 */
async function tellGoing(t: TicketRow, title: string, now: Date): Promise<void> {
  const db = getAdminDB()
  if (startsAt(t.onDate, t.starts) > now) {
    const rows = await db.select({ id: booking.id, code: booking.code, onDate: booking.onDate, contactEmail: booking.contactEmail, contactPhone: booking.contactPhone }).from(booking)
      .where(and(isNull(booking.forgottenAt), lte(booking.createdAt, t.decidedAt!), inArray(booking.status, ['awaiting_partner', 'confirmed', 'balance_due', 'paid']), sql`exists (select 1 from booking_line l where l.booking_id = ${booking.id} and l.product_id = ${t.productId}::uuid and l.on_date = ${t.onDate}::date and l.status not in ('cancelled', 'declined'))`,
        // Somebody waiting for their money back isn't told it's on
        sql`not exists (select 1 from hunt_ticket_booking y where y.ticket_id = ${t.id}::uuid and y.booking_id = ${booking.id} and y.asked_back_at is not null)`)).orderBy(asc(booking.createdAt))
    const untold: string[] = []
    let waiting = false
    for (const b of rows) {
      try { await writeTo(b, `on:${t.id}:${b.id}`, `hunt-on-${t.id}-${b.id}`, { what: 'on', title, date: t.onDate, from: t.starts }) }
      catch (err) {
        waiting = true
        if (!(err instanceof MessageRetry)) console.error(`[hunt-tickets] ${b.code} not told it is on: ${String((err as Error).message).split('\n')[0]!.slice(0, 160)}`)
        if (!(err instanceof MessageRetry) || !Object.values(err.outcomes).some(reached)) untold.push(b.code)
      }
    }
    if (waiting && now.getTime() < Math.min(t.decidedAt!.getTime() + GIVE_UP_MS, startsAt(t.onDate, t.starts).getTime() - GIVE_UP_MS / 4)) return
    for (const code of untold) await raiseAttention({ kind: 'notice_failed', key: `untold:hunt_on:${t.id}:${code}`, bookingCode: code, detail: `The guest hasn't been told that their hunt on ${t.onDate} at ${t.starts} goes ahead: no message went. Ring them; the way in is on their booking's page.` })
  }
  await db.update(huntTicket).set({ goingToldAt: new Date() }).where(eq(huntTicket.id, t.id))
}

/**
 * It goes ahead and nobody has opened it, so whoever paid has no way in: said
 * once to a person, some hours before the start (System → Planner), or after
 * it when the job was late. Nothing is refunded by itself: it may have been
 * played on paper.
 */
async function ringUnopened(now: Date): Promise<void> {
  const db = getAdminDB()
  const rows = await db.select({ t: huntTicket, title: product.name }).from(huntTicket).innerJoin(product, eq(product.id, huntTicket.productId)).where(and(eq(huntTicket.status, 'going'), sql`not exists (select 1 from ${hunt} where ${hunt.ticketId} = ${huntTicket.id})`, sql`not exists (select 1 from ${moneyAttention} where ${moneyAttention.dedupeKey} = 'hunt_ticket_unopened:' || ${huntTicket.id}::text)`))
  for (const { t, title } of rows) {
    const start = startsAt(t.onDate, t.starts)
    const hours = (t.rules as HuntTicketRules).openHours ?? HUNT_TICKET_RULES.defaults.openHours
    if (start.getTime() - now.getTime() > hours * 3_600_000) continue
    const { sold } = await ticketCounts(db, t)
    if (!sold) continue
    await raiseAttention({ kind: 'refund_not_started', key: `hunt_ticket_unopened:${t.id}`, detail: start > now
      ? `${title} goes ahead on ${t.onDate} at ${t.starts} with ${sold} players, and nobody has opened it, so none of them can join a team. Open it in System → Hunts, or call it off in By the ticket and everyone is refunded.`
      : `${title} was to start on ${t.onDate} at ${t.starts} with ${sold} players, and nobody had opened it. If it wasn't played, cancel each booking with a full refund.` })
  }
}

/** Every booking dealt with: a hunt that moved is on sale again on its second day, counted again before it; a refunded one is over */
async function finish(id: string): Promise<void> {
  const out = await getAdminDB().transaction(async (tx) => {
    const [t] = await tx.select().from(huntTicket).where(eq(huntTicket.id, id)).for('update')
    if (!t || (t.status !== 'moving' && t.status !== 'refunding')) return null
    if (await tx.$count(huntTicketBooking, and(eq(huntTicketBooking.ticketId, id), eq(huntTicketBooking.state, 'due')))) return null
    if (t.status === 'refunding') {
      // Somebody a person hadn't moved yet has no day to move to any more: said again, for the refund
      await tx.execute(sql`
        insert into money_attention (id, kind, dedupe_key, booking_code, detail)
        select gen_random_uuid(), 'refund_not_started', 'hunt_ticket_off:' || x.id, b.code, ${`The hunt this booking was to move to, on ${t.onDate}, is off as well. Don't move it: refund all of its hunt on the booking, and tell the guest.`}
        from hunt_ticket_booking x join booking b on b.id = x.booking_id
        where x.ticket_id = ${id}::uuid and x.to_do = 'move' and x.state = 'raised' and b.status = any(${sql.param([...CANCELLABLE])}::text[])
          and exists (select 1 from booking_line l where l.booking_id = b.id and l.product_id = ${t.productId}::uuid and l.on_date = x.from_date and l.status not in ('cancelled', 'declined'))
        on conflict (dedupe_key) do nothing`)
      await tx.update(huntTicket).set({ status: 'refunded' }).where(eq(huntTicket.id, id))
      return { action: 'hunt_ticket.refunded', onDate: t.onDate }
    }
    const day = t.moveTo!
    await tx.update(huntTicket).set({ status: 'on_sale', onDate: day, movedFrom: t.onDate, moveTo: null, ifShort: 'refund', decideAt: decideAt(day, t.starts, (t.rules as HuntTicketRules).cutoffHours), decidedAt: null }).where(eq(huntTicket.id, id))
    await tx.update(huntSponsor).set({ onDate: day }).where(eq(huntSponsor.ticketId, id))
    return { action: 'hunt_ticket.moved', onDate: day }
  })
  if (out) await trace({ action: out.action, subject: { type: 'hunt_ticket', id }, facts: { onDate: out.onDate } })
}

/**
 * The job, every few minutes: decides what has come to its cutoff, goes
 * through what was decided, and tells the ticket holders. It runs whether or
 * not the switch is on: a hunt on sale keeps its promise.
 */
export async function settleTickets(now = new Date()): Promise<{ decided: number, settled: number }> {
  const db = getAdminDB()
  let decided = 0
  const quietly = async (what: string, f: () => Promise<unknown>) => {
    try { return await f() }
    catch (err) { console.error(`[hunt-tickets] ${what}: ${String((err as { cause?: Error }).cause?.message ?? (err as Error).message).split('\n')[0]!.slice(0, 160)}`) }
  }
  const due = await db.select({ id: huntTicket.id }).from(huntTicket).where(and(eq(huntTicket.status, 'on_sale'), lte(huntTicket.decideAt, now))).orderBy(asc(huntTicket.decideAt))
  for (const { id } of due) if (await quietly('Not decided', () => decide(id, now))) decided++

  let settled = 0
  const open = await db.select().from(huntTicket).where(inArray(huntTicket.status, ['moving', 'refunding']))
  for (const t of open) {
    // Not listed, not finished: the next run tries again
    if (!await quietly('Bookings not listed', () => listBookings(t))) continue
    const rows = await db.select().from(huntTicketBooking).where(and(eq(huntTicketBooking.ticketId, t.id), eq(huntTicketBooking.state, 'due'))).orderBy(asc(huntTicketBooking.createdAt), asc(huntTicketBooking.id))
    for (const row of rows) {
      await quietly('A booking not settled', () => settleOne(t, row))
      settled++
    }
    await quietly('Not finished', () => finish(t.id))
  }

  const going = await db.select({ t: huntTicket, title: product.name }).from(huntTicket).innerJoin(product, eq(product.id, huntTicket.productId)).where(and(eq(huntTicket.status, 'going'), isNull(huntTicket.goingToldAt), isNotNull(huntTicket.decidedAt)))
  for (const x of going) await quietly('Ticket holders not told it is on', () => tellGoing(x.t, x.title, now))

  await quietly('Unopened hunts not raised', () => ringUnopened(now))

  const untold = await db.select({ row: huntTicketBooking, t: huntTicket, title: product.name }).from(huntTicketBooking).innerJoin(huntTicket, eq(huntTicket.id, huntTicketBooking.ticketId)).innerJoin(product, eq(product.id, huntTicket.productId))
    .where(and(eq(huntTicketBooking.state, 'done'), isNull(huntTicketBooking.toldAt))).orderBy(asc(huntTicketBooking.doneAt)).limit(200)
  for (const x of untold) await quietly('A guest not told', () => tellOne(x.t, x.row, x.title, now))
  return { decided, settled }
}
