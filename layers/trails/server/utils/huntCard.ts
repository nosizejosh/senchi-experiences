import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { booking, huntTicket, huntTicketBooking, moneyAttention, product, trail } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { tellAttention } from '../../../booking/server/utils/attention'
import { HUNT_RULES } from '../../shared/utils/huntRules'
import { guestMark, type SponsorMark } from '../../shared/utils/sponsor'
import { momentWords, startsAt, type IfShort } from '../../shared/utils/huntTicket'
import { HUNT_TICKET_RULES } from '../../shared/utils/huntTicketRules'
import { EMPTY_TRAIL, type TrailDoc } from '../../shared/utils/trail'
import { entryOf, huntEntry } from './huntEntry'
import { stateOf } from './huntPeople'
import { huntStanding, movedAlong } from './huntTicketGuard'
import { ticketCounts } from './huntTicketSettle'
import { sponsorOf } from './sponsorData'

/**
 * A public hunt as a guest reads it (#1114, #1336): its own page before they
 * buy, and the card at the top of a booking, as it changes. Counts and days
 * alone; who else has a ticket is never said, nor a sponsor on a booking (D518).
 */

/* ----- Its page, before anyone buys ----- */

export interface PublicHunt {
  onDate: string
  starts: string
  ends: string
  treasures: number
  teamPeople: number
  prize: string | null
  sponsor: SponsorMark | null
  sold: number
  least: number
  /** Places nobody has, or is paying for */
  left: number
  /** The least has been reached, or it was decided that it goes ahead */
  on: boolean
  decideAt: string
  ifShort: IfShort
  moveTo: string | null
  movedFrom: string | null
}
/** The hunt on sale as this product; null when it isn't one, and its page is then any experience's */
export async function publicHunt(slug: string): Promise<PublicHunt | null> {
  const db = getAdminDB()
  const [r] = await db.select({ t: huntTicket, draft: trail.draft }).from(huntTicket).innerJoin(product, eq(product.id, huntTicket.productId)).leftJoin(trail, eq(trail.productId, product.id))
    .where(and(eq(product.slug, slug), eq(product.status, 'published'), huntStanding(), inArray(huntTicket.status, ['on_sale', 'going']))).limit(1)
  if (!r || startsAt(r.t.onDate, r.t.starts) <= new Date() || (await rulesNow(HUNT_TICKET_RULES)).open !== 'on') return null
  const t = r.t
  const [{ sold }, rules, sponsor, [day]] = await Promise.all([
    ticketCounts(db, t), rulesNow(HUNT_RULES), sponsorOf({ ticket: t.id }, 'page'),
    db.execute(sql`select coalesce(sum(case when closed then 0 else greatest(0, capacity - booked - held) end), 0)::int as left from slot where product_id = ${t.productId}::uuid and on_date = ${t.onDate}::date`).then(x => x.rows as Array<{ left: number }>)
  ])
  return {
    onDate: t.onDate, starts: t.starts, ends: t.ends, treasures: ((r.draft as TrailDoc | null) ?? EMPTY_TRAIL).treasures.filter(x => !x.byWater).length, teamPeople: rules.teamPeople, prize: t.prize, sponsor: guestMark(sponsor),
    sold, least: t.least, left: Number(day?.left ?? 0), on: t.status === 'going' || sold >= t.least, decideAt: t.decideAt.toISOString(), ifShort: t.ifShort, moveTo: t.moveTo, movedFrom: t.movedFrom
  }
}

/* ----- The card on a booking ----- */

export interface HuntCardView {
  state: 'waiting' | 'on' | 'moved' | 'off'
  title: string
  onDate: string
  starts: string
  tickets: number
  sold: number
  least: number
  decideAt: string
  /** The page a friend can buy from, while there is room */
  page: string | null
  /** The booking's own link into the hunt, for everyone on it; once it goes ahead */
  lobby: string | null
  /** The lobby is open */
  opened: boolean
  /** Its start has come */
  started: boolean
  movedFrom: string | null
  /** They asked for their money back after a move, and a person is seeing to it */
  asked: boolean
  /** Called off by a person: why, as the message said */
  calledOff: string | null
  /** What is on its way back to them */
  backPesewas: number | null
}
/** The card at the top of a booking with tickets to a public hunt; null for any other, and for one not paid for */
export async function huntCard(bookingId: string): Promise<HuntCardView | null> {
  const db = getAdminDB()
  const [b] = await db.select({ id: booking.id, code: booking.code, cancelReason: booking.cancelReason, status: booking.status }).from(booking).where(eq(booking.id, bookingId)).limit(1)
  const e = b && await entryOf(b)
  if (!e) return null
  const t = e.ticket
  const [[p], [row]] = await Promise.all([
    db.select({ name: product.name, slug: product.slug, status: product.status }).from(product).where(eq(product.id, t.productId)).limit(1),
    db.select().from(huntTicketBooking).where(and(eq(huntTicketBooking.ticketId, t.id), eq(huntTicketBooking.bookingId, b.id))).orderBy(sql`${huntTicketBooking.createdAt} desc`).limit(1)
  ])
  const { sold } = await ticketCounts(db, t)
  const base: HuntCardView = {
    state: 'waiting', title: p!.name, onDate: t.onDate, starts: t.starts, tickets: e.tickets, sold, least: t.least, decideAt: t.decideAt.toISOString(),
    page: null, lobby: null, opened: false, started: startsAt(t.onDate, t.starts) <= new Date(), movedFrom: null, asked: false, calledOff: null, backPesewas: null
  }
  // Off for everybody, and this booking let go with it: its own line of what is coming back, whatever Paystack has done so far
  if (row?.toDo === 'refund' && row.paid && row.state !== 'due' && ['cancelled', 'refunded'].includes(b.status) && b.cancelReason === 'full_refund') {
    const [r] = (await db.execute(sql`select coalesce(sum(r.amount_pesewas), 0)::int as n from payment_refund r join payment y on y.id = r.payment_id where y.booking_id = ${b.id}::uuid and r.status <> 'failed'`)).rows as Array<{ n: number }>
    return { ...base, state: 'off', onDate: row.fromDate, calledOff: t.calledOff, backPesewas: Number(r?.n) || null }
  }
  const asked = !!row?.askedBackAt && ['awaiting_partner', 'confirmed', 'balance_due', 'paid'].includes(b.status)
  const moved = !!row && (await db.execute(sql`select 1 from hunt_ticket_booking x join hunt_ticket t on t.id = x.ticket_id join booking b on b.id = x.booking_id where x.id = ${row.id}::uuid and ${movedAlong}`)).rows.length > 0
  if (asked) return { ...base, state: 'moved', movedFrom: t.movedFrom, asked }
  // A day being settled says nothing for the few minutes it takes: the message that follows does
  if (!e.tickets || !['on_sale', 'going'].includes(t.status)) return null
  // Over, stopped once it had begun, or its day gone by with nobody in: nothing left to say
  if (e.hunt ? ['off', 'over'].includes(stateOf(e.hunt)) : startsAt(t.onDate, t.ends) <= new Date()) return null
  if (t.status === 'going') return { ...base, state: 'on', lobby: `/hunt/${huntEntry(b)}`, opened: !!e.hunt, movedFrom: t.movedFrom }
  return { ...base, state: moved ? 'moved' : 'waiting', movedFrom: moved ? t.movedFrom : null, page: p!.status === 'published' ? `/experiences/${p!.slug}` : null }
}

/**
 * "Get my money back" after a move (D517): a person cancels it, since money
 * leaves only by staff or by the cutoff's own job. Asking in time is what
 * counts: from now they have no ticket, and all of it goes back however long
 * the cancelling takes (`promisedInFull()`). Asked and handed over in one
 * step, so neither is there without the other.
 */
export async function askMoneyBack(bookingId: string): Promise<void> {
  const db = getAdminDB()
  const late = () => createError({ statusCode: 409, statusMessage: 'The time to ask has passed. Ask a person on WhatsApp, under Help.' })
  const raised = await db.transaction(async (tx) => {
    const [x] = await tx.select({ row: huntTicketBooking, t: huntTicket, code: booking.code, status: booking.status }).from(huntTicketBooking).innerJoin(huntTicket, eq(huntTicket.id, huntTicketBooking.ticketId)).innerJoin(booking, eq(booking.id, huntTicketBooking.bookingId))
      .where(and(eq(huntTicketBooking.bookingId, bookingId), sql`exists (select 1 from hunt_ticket_booking x join hunt_ticket t on t.id = x.ticket_id join booking b on b.id = x.booking_id where x.id = ${huntTicketBooking.id} and ${movedAlong})`)).limit(1).for('update', { of: huntTicket })
    if (!x || !['awaiting_partner', 'confirmed', 'balance_due', 'paid'].includes(x.status)) throw createError({ statusCode: 409, statusMessage: 'There is nothing to give back on this booking.' })
    if (x.row.askedBackAt) return null
    if (x.t.status !== 'on_sale' || x.t.decideAt <= new Date()) throw late()
    const at = new Date()
    // Read before the lock was ours: two taps at once are one, by what this changes
    const asked = await tx.update(huntTicketBooking).set({ askedBackAt: at }).where(and(eq(huntTicketBooking.id, x.row.id), isNull(huntTicketBooking.askedBackAt))).returning({ id: huntTicketBooking.id })
    if (!asked.length) return null
    const [item] = await tx.insert(moneyAttention).values({ kind: 'refund_not_started', dedupeKey: `hunt_ticket_back:${x.row.id}:${at.getTime()}`, bookingCode: x.code, detail: `Their hunt moved to ${x.t.onDate}, that day doesn't suit them, and they asked for their money back before ${momentWords(x.t.decideAt)}. All of it was promised: cancel the booking on its own page, and it refunds in full by itself. If they change their mind, give the ticket back in System → Hunts → By the ticket.` })
      .onConflictDoNothing({ target: moneyAttention.dedupeKey }).returning({ id: moneyAttention.id })
    return { id: item?.id ?? null, code: x.code }
  })
  if (!raised) return
  if (raised.id) await tellAttention(raised.id)
  await trace({ action: 'hunt_ticket.asked_back', subject: { type: 'booking', id: raised.code } })
}
