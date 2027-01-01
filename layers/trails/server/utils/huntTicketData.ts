import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, like, sql } from 'drizzle-orm'
import { booking, hunt, huntSponsor, huntTicket, huntTicketBooking, moneyAttention, organization, product, scheduleException, scheduleRule, sponsor, trail } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { bookingModeNow } from '../../../catalogue/server/utils/instantPause'
import { BOOKING_RULES, earliestBookable, latestBookable } from '../../../booking/shared/utils/bookingRules'
import { CANCELLABLE } from '../../../booking/shared/utils/cancel'
import { HUNT_RULES } from '../../shared/utils/huntRules'
import { decideAt, startsAt, ticketBlockers, type IfShort, type TicketAsk, type TicketProduct } from '../../shared/utils/huntTicket'
import { HUNT_TICKET_RULES } from '../../shared/utils/huntTicketRules'
import { namesSponsor } from '../../shared/utils/sponsor'
import type { TrailDoc } from '../../shared/utils/trail'
import { huntStanding } from './huntTicketGuard'
import { closeDay, departure, slotsFollow, ticketCounts, type TicketRow } from './huntTicketSettle'

/**
 * Public hunts by the ticket (#1114, D517): putting one on sale, the list,
 * and calling one off. A ticket is an ordinary booking of the hunt's own
 * product, so its price, its hold, its payment and its refund are the booking
 * layer's and no amount is worked out here. What happens at the cutoff is in
 * huntTicketSettle.ts.
 */
const refuse = (statusCode: number, statusMessage: string, data?: Record<string, unknown>) => createError({ statusCode, statusMessage, ...(data ? { data } : {}) })
const today = () => new Date().toISOString().slice(0, 10)

/** Read before a transaction, so it never waits on a second connection */
const settingsNow = async () => {
  const [rules, hunts, ahead] = await Promise.all([rulesNow(HUNT_TICKET_RULES), rulesNow(HUNT_RULES), rulesNow(BOOKING_RULES)])
  return { rules, hunts, latest: latestBookable(ahead), earliest: (at: Date) => earliestBookable(ahead, at) }
}
async function weigh(ask: TicketAsk, s: Awaited<ReturnType<typeof settingsNow>>, db: Pick<ReturnType<typeof getAdminDB>, 'select' | '$count'> = getAdminDB()) {
  const [p] = await db.select({ id: product.id, organizationId: product.organizationId, name: product.name, status: product.status, price: product.guestPricePesewas, kind: product.kind, priceBasis: product.priceBasis, bookingMode: bookingModeNow, inStay: product.inStay, allotment: product.dailyInstantAllotment, draft: trail.draft })
    .from(product).leftJoin(trail, eq(trail.productId, product.id)).where(eq(product.id, ask.product)).limit(1)
  let facts: TicketProduct | null = null
  if (p) {
    // A day an earlier hunt was on, closed since, isn't a day it runs
    const shut = await db.select({ day: scheduleException.onDate }).from(scheduleException).where(and(eq(scheduleException.productId, p.id), eq(scheduleException.closed, true), gte(scheduleException.onDate, today())))
    const times = await db.select({ from: scheduleRule.validFrom, to: scheduleRule.validTo }).from(scheduleRule).where(eq(scheduleRule.productId, p.id))
    const closed = shut.map(x => x.day)
    const stands = await db.$count(huntTicket, and(eq(huntTicket.productId, p.id), huntStanding()))
    facts = { priced: p.price != null && p.price > 0, anyDay: p.status === 'published' && !times.length, kind: p.kind, priceBasis: p.priceBasis, bookingMode: p.bookingMode, inStay: p.inStay, allotment: p.allotment, trail: p.draft as TrailDoc | null, runs: times.some(r => (!r.to || r.to >= today()) && !(r.from === r.to && closed.includes(r.from))), closed, standing: stands > 0 }
  }
  return { product: p ?? null, blockers: ticketBlockers(ask, facts, s.rules, s.hunts, new Date(), s) }
}
export const checkTicket = async (ask: TicketAsk) => ({ blockers: (await weigh(ask, await settingsNow())).blockers })

/** Puts it on sale. What is promised here is never changed after: it is what people pay under */
export async function openTicket(ask: TicketAsk, userId: string): Promise<{ id: string }> {
  const settings = await settingsNow()
  const made = await getAdminDB().transaction(async (tx) => {
    // One at a time for a product, and everything read again under it
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`hunt-ticket:${ask.product}`}))`)
    const w = await weigh(ask, settings, tx)
    if (w.blockers.length || !w.product) throw refuse(422, 'Not ready to go on sale', { blockers: w.blockers })
    const values = {
      organizationId: w.product.organizationId,
      productId: w.product.id,
      onDate: ask.date,
      starts: ask.from,
      ends: ask.to,
      least: ask.least,
      most: ask.most,
      decideAt: decideAt(ask.date, ask.from, settings.rules.cutoffHours),
      ifShort: ask.ifShort,
      moveTo: ask.ifShort === 'move' ? ask.moveTo : null,
      prize: ask.prize.replace(/\s+/g, ' ').trim() || null,
      rules: settings.rules,
      createdBy: userId
    }
    const [t] = await tx.insert(huntTicket).values(values).returning({ id: huntTicket.id })
    await tx.insert(scheduleRule).values(departure(values, ask.date))
    return { id: t!.id, productId: w.product.id }
  })
  await slotsFollow(made.productId)
  await trace({ action: 'hunt_ticket.opened', userId, subject: { type: 'hunt_ticket', id: made.id }, facts: { onDate: ask.date, least: ask.least, most: ask.most, method: ask.ifShort, ...(ask.ifShort === 'move' ? { date: ask.moveTo } : {}) } })
  return { id: made.id }
}

/**
 * Called off by a person, before it starts: everyone gets all their money
 * back, as when too few come. `players` is how many the page showed, so
 * nobody refunds more people than they read.
 */
export async function callOffTicket(id: string, o: { reason: string, players: number }, userId: string): Promise<void> {
  const why = o.reason.replace(/\s+/g, ' ').trim()
  if (why.length < 5 || why.length > 160) throw refuse(422, 'Say why, in 5 to 160 characters: the ticket holders read it.')
  const productId = await getAdminDB().transaction(async (tx) => {
    const [t] = await tx.select().from(huntTicket).where(eq(huntTicket.id, id)).for('update')
    if (!t) throw refuse(404, 'That hunt isn\'t here any more.')
    if (t.status !== 'on_sale' && t.status !== 'going') throw refuse(409, t.status === 'refunded' ? 'It is off already.' : 'It is being settled now. Look again in a few minutes.')
    if (startsAt(t.onDate, t.starts) <= new Date()) throw refuse(409, 'It has started, so its tickets are refunded one by one, on each booking.')
    // It is in a text and an email, where no sponsor's name goes (D518)
    const [by] = await tx.select({ name: sponsor.name }).from(huntSponsor).innerJoin(sponsor, eq(sponsor.id, huntSponsor.sponsorId)).where(eq(huntSponsor.ticketId, id)).limit(1)
    if (by && namesSponsor(why, by.name)) throw refuse(422, 'The ticket holders read this, so leave the sponsor\'s name out of it.')
    const { sold } = await ticketCounts(tx, t)
    if (sold !== o.players) throw refuse(409, `${sold} players have tickets now, not ${o.players}. Look at it again, then call it off.`, { players: sold })
    // Whoever has its lobby open reads why, as the ticket holders do. Before the day's places: `matchSeats()` holds a hunt while it waits for a booking, whose cancelling waits for them
    await tx.update(hunt).set({ stoppedAt: new Date(), stoppedReason: why, version: sql`${hunt.version} + 1` }).where(and(eq(hunt.ticketId, id), isNull(hunt.stoppedAt)))
    await closeDay(tx, t, 'refund', sold, why)
    return t.productId
  })
  await slotsFollow(productId)
  await trace({ action: 'hunt_ticket.called_off', userId, subject: { type: 'hunt_ticket', id }, facts: { players: o.players }, words: { reason: why } })
}

/**
 * Somebody who asked for their money back after a move and keeps their ticket
 * after all: they have their place again, and the item for a person is closed.
 * Until the start, by a person who has spoken to them.
 */
export async function keepTicket(id: string, code: string, userId: string): Promise<void> {
  await getAdminDB().transaction(async (tx) => {
    const [t] = await tx.select().from(huntTicket).where(eq(huntTicket.id, id)).for('update')
    if (!t) throw refuse(404, 'That hunt isn\'t here any more.')
    const [x] = await tx.select({ row: huntTicketBooking.id, status: booking.status }).from(huntTicketBooking).innerJoin(booking, eq(booking.id, huntTicketBooking.bookingId))
      .where(and(eq(huntTicketBooking.ticketId, id), eq(booking.code, code), isNotNull(huntTicketBooking.askedBackAt))).limit(1)
    if (!x) throw refuse(409, 'This booking isn\'t waiting for its money back.')
    if (!CANCELLABLE.has(x.status)) throw refuse(409, 'This booking has ended: its money is on its way.')
    if (!['on_sale', 'going'].includes(t.status) || startsAt(t.onDate, t.starts) <= new Date()) throw refuse(409, 'Too late: the hunt is off, or has started. Cancel the booking instead.')
    await tx.update(huntTicketBooking).set({ askedBackAt: null }).where(eq(huntTicketBooking.id, x.row))
    await tx.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: userId }).where(and(eq(moneyAttention.bookingCode, code), like(moneyAttention.dedupeKey, `hunt_ticket_back:${x.row}:%`), eq(moneyAttention.status, 'open')))
  })
  await trace({ action: 'hunt_ticket.kept', userId, subject: { type: 'booking', id: code } })
}

export interface TicketForAdmin {
  id: string
  product: string
  host: string
  /** Its product is on sale, so people can buy */
  published: boolean
  status: TicketRow['status']
  onDate: string
  starts: string
  ends: string
  least: number
  most: number
  sold: number
  held: number
  decideAt: string
  ifShort: IfShort
  moveTo: string | null
  movedFrom: string | null
  soldThen: number | null
  calledOff: string | null
  started: boolean
  prize: string | null
  /** The hunt its ticket holders play, once it is opened */
  hunt: string | null
  /** Bookings a person has to see to: codes, never who */
  byHand: string[]
  /** Bookings that asked for their money back after a move, and aren't cancelled yet: codes */
  askedBack: string[]
  /** Still to move or refund */
  left: number
}
export async function ticketList(): Promise<TicketForAdmin[]> {
  const db = getAdminDB()
  const rows = await db.select({ t: huntTicket, product: product.name, productStatus: product.status, host: organization.name, hunt: hunt.id }).from(huntTicket).leftJoin(hunt, eq(hunt.ticketId, huntTicket.id)).innerJoin(product, eq(product.id, huntTicket.productId)).innerJoin(organization, eq(organization.id, huntTicket.organizationId)).orderBy(desc(huntTicket.onDate), desc(huntTicket.id)).limit(100)
  if (!rows.length) return []
  const todo = await db.select({ ticketId: huntTicketBooking.ticketId, state: huntTicketBooking.state, code: booking.code }).from(huntTicketBooking).innerJoin(booking, eq(booking.id, huntTicketBooking.bookingId))
    .where(and(inArray(huntTicketBooking.ticketId, rows.map(r => r.t.id)), inArray(huntTicketBooking.state, ['due', 'raised']))).orderBy(asc(booking.code))
  const asked = await db.select({ ticketId: huntTicketBooking.ticketId, code: booking.code }).from(huntTicketBooking).innerJoin(booking, eq(booking.id, huntTicketBooking.bookingId))
    .where(and(inArray(huntTicketBooking.ticketId, rows.map(r => r.t.id)), isNotNull(huntTicketBooking.askedBackAt), inArray(booking.status, [...CANCELLABLE] as Array<typeof booking.$inferSelect['status']>))).orderBy(asc(booking.code))
  return await Promise.all(rows.map(async ({ t, product: name, productStatus, host, hunt: opened }) => {
    const { sold, held } = await ticketCounts(db, t)
    const mine = todo.filter(x => x.ticketId === t.id)
    return { id: t.id, product: name, host, published: productStatus === 'published', status: t.status, onDate: t.onDate, starts: t.starts, ends: t.ends, least: t.least, most: t.most, sold, held, decideAt: t.decideAt.toISOString(), ifShort: t.ifShort, moveTo: t.moveTo, movedFrom: t.movedFrom, soldThen: t.soldThen, calledOff: t.calledOff, started: startsAt(t.onDate, t.starts) <= new Date(), prize: t.prize, hunt: opened, byHand: mine.filter(x => x.state === 'raised').map(x => x.code), askedBack: asked.filter(x => x.ticketId === t.id).map(x => x.code), left: mine.filter(x => x.state === 'due').length }
  }))
}

/** What a ticket can be sold as: experiences priced per person that have a trail */
export async function ticketProducts(): Promise<Array<{ id: string, label: string }>> {
  const rows = await getAdminDB().select({ id: product.id, name: product.name, host: organization.name }).from(product).innerJoin(trail, eq(trail.productId, product.id)).innerJoin(organization, eq(organization.id, product.organizationId))
    .where(and(eq(product.kind, 'experience'), eq(product.priceBasis, 'per_person'))).orderBy(asc(organization.name), asc(product.name))
  return rows.map(r => ({ id: r.id, label: `${r.name} · ${r.host}` }))
}
