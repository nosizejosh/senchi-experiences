import { createHmac, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm'
import { booking, hunt, huntPlayer, huntTeam, huntTicket } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { hashToken, newMemberToken } from '../../../groups/server/utils/groupData'
import { GROUP_MEMBER_HEADER } from '../../../groups/shared/utils/groupPlan'
import { cleanPlayerName, HUNT_ADULT_VERSION, HUNT_ENTRY, joinLone, seatTeams } from '../../shared/utils/huntSeats'
import type { HuntRules } from '../../shared/utils/huntRules'
import { startsAt } from '../../shared/utils/huntTicket'
import { stateOf, type HuntRow } from './huntPeople'
import { retentionEras } from '../../../booking/server/utils/retentionPeriods'
import { eraAt } from '../../../shared/shared/utils/ruleSettings'

/**
 * Ticket holders into their hunt (#1336, D524). A booking has one link, made
 * from its code and signed for this alone: it opens no booking, pays nothing
 * and shows no contact. It has as many places as the booking has tickets;
 * each is a row in `hunt_player` from the moment the hunt is opened, on a
 * team, and somebody's once a phone took it with a name and a yes to 18 or
 * over. The bookings stay the booking layer's: here they are only counted.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
const refuse = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

function key(): Buffer {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Bookings are not configured' })
  return createHmac('sha256', secret).update('senchi-hunt-entry-v1').digest()
}
const sign = (bookingId: string) => createHmac('sha256', key()).update(`hunt:${bookingId}`).digest('base64url').slice(0, 22)
export const huntEntry = (b: { code: string, id: string }) => `${b.code}.${sign(b.id)}`

/** A booking with tickets to a public hunt, and the hunt once it is opened */
export interface Entry {
  booking: { id: string, code: string }
  ticket: typeof huntTicket.$inferSelect
  hunt: HuntRow | null
  /** Tickets it has paid for; 0 once it is cancelled */
  tickets: number
}

/**
 * Who has a ticket to a day's hunt: each booking paid for, in part or whole,
 * and how many, as the cutoff counts them (`ticketCounts()`).
 */
const holders = async (db: Pick<Db, 'execute'>, t: { id: string, productId: string, onDate: string }, bookingId?: string): Promise<Array<{ booking: string, seats: number }>> => (await db.execute(sql`
  select b.id as booking, sum(coalesce(l.units, l.guests, b.guests))::int as seats from booking_line l join booking b on b.id = l.booking_id
  where l.product_id = ${t.productId}::uuid and l.on_date = ${t.onDate}::date and l.status not in ('cancelled', 'declined')
    and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed')
    and not exists (select 1 from hunt_ticket_booking y where y.ticket_id = ${t.id}::uuid and y.booking_id = b.id and y.asked_back_at is not null) ${bookingId ? sql`and b.id = ${bookingId}::uuid` : sql``}
  group by b.id, b.created_at order by b.created_at, b.id`)).rows as Array<{ booking: string, seats: number }>

/** The ticket a booking has: on its day now, else the last it had (a hunt that moved takes its bookings along) */
export async function ticketOf(bookingId: string): Promise<typeof huntTicket.$inferSelect | null> {
  const [r] = (await getAdminDB().execute(sql`
    select t.id from hunt_ticket t join booking_line l on l.product_id = t.product_id
    where l.booking_id = ${bookingId}::uuid and (l.on_date = t.on_date or exists (select 1 from hunt_ticket_booking x where x.ticket_id = t.id and x.booking_id = l.booking_id))
    order by (l.on_date = t.on_date) desc, t.on_date desc, t.id desc limit 1`)).rows as Array<{ id: string }>
  if (!r) return null
  const [t] = await getAdminDB().select().from(huntTicket).where(eq(huntTicket.id, r.id)).limit(1)
  return t ?? null
}
export async function entryOf(b: { id: string, code: string }): Promise<Entry | null> {
  const ticket = await ticketOf(b.id)
  if (!ticket) return null
  const db = getAdminDB()
  const [[h], [mine]] = await Promise.all([db.select().from(hunt).where(eq(hunt.ticketId, ticket.id)).limit(1), holders(db, ticket, b.id)])
  return { booking: b, ticket, hunt: h ?? null, tickets: Number(mine?.seats ?? 0) }
}
/** The entry a link names; null for a link that isn't one, whatever is wrong with it */
export async function readEntry(code: string): Promise<Entry | null> {
  const m = HUNT_ENTRY.exec(code)
  if (!m) return null
  const [b] = await getAdminDB().select({ id: booking.id, code: booking.code, forgottenAt: booking.forgottenAt }).from(booking).where(eq(booking.code, m[1]!)).limit(1)
  if (!b || b.forgottenAt) return null
  const [want, got] = [Buffer.from(sign(b.id)), Buffer.from(m[2]!)]
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null
  return await entryOf({ id: b.id, code: b.code })
}

/** Somebody in a hunt: a member of its plan, or whoever took a ticket */
export interface HuntPerson { id: string, firstName: string, organiser: boolean, bookingId: string | null }

/** The ticket holder whose phone asks, by the key it was given */
export async function playerOf(event: H3Event, e: Entry): Promise<HuntPerson | null> {
  const token = String(getRequestHeader(event, GROUP_MEMBER_HEADER) ?? '')
  if (!e.hunt || !/^[\w-]{40,60}$/.test(token)) return null
  const [p] = await getAdminDB().select({ id: huntPlayer.id, firstName: huntPlayer.firstName }).from(huntPlayer)
    .where(and(eq(huntPlayer.huntId, e.hunt.id), eq(huntPlayer.bookingId, e.booking.id), eq(huntPlayer.tokenHash, hashToken(token)))).limit(1)
  return p ? { id: p.id, firstName: p.firstName ?? '', organiser: false, bookingId: e.booking.id } : null
}

/**
 * Makes the places match the tickets, in the caller's transaction, which
 * holds the hunt's row: new ones get a team; those of a booking that was
 * cancelled, or has fewer tickets now, go, the ones nobody took first, and
 * whoever that leaves alone on a team joins another. Once
 * it has started nobody is taken out. Somebody who paid always gets a place:
 * with every team full, in the smallest.
 */
export async function matchSeats(tx: Tx, h: HuntRow): Promise<boolean> {
  if (!h.ticketId || h.stoppedAt || h.endsAt <= new Date()) return false
  const [t] = await tx.select({ id: huntTicket.id, productId: huntTicket.productId, onDate: huntTicket.onDate }).from(huntTicket).where(eq(huntTicket.id, h.ticketId)).limit(1)
  const [want, had, teams] = [await holders(tx, t!), await tx.select({ id: huntPlayer.id, bookingId: huntPlayer.bookingId, teamId: huntPlayer.teamId, adultAt: huntPlayer.adultAt }).from(huntPlayer).where(eq(huntPlayer.huntId, h.id)), await tx.select({ id: huntTeam.id }).from(huntTeam).where(eq(huntTeam.huntId, h.id)).orderBy(asc(huntTeam.idx))]
  const gone: string[] = []
  if (h.startsAt > new Date()) {
    for (const id of new Set(had.map(p => p.bookingId!))) {
      const theirs = had.filter(p => p.bookingId === id).sort((a, b) => (a.adultAt ? a.adultAt.getTime() : Infinity) - (b.adultAt ? b.adultAt.getTime() : Infinity))
      gone.push(...theirs.slice(Number(want.find(w => w.booking === id)?.seats ?? 0)).map(p => p.id))
    }
    if (gone.length) await tx.delete(huntPlayer).where(inArray(huntPlayer.id, gone))
  }
  const stay = had.filter(p => !gone.includes(p.id))
  const people = Number((h.rules as unknown as HuntRules).teamPeople)
  for (const m of gone.length ? joinLone(stay.map(p => ({ id: p.id, team: p.teamId })), people) : []) {
    stay.find(p => p.id === m.id)!.teamId = m.team
    await tx.update(huntPlayer).set({ teamId: m.team }).where(eq(huntPlayer.id, m.id))
  }
  const short = want.map(w => ({ booking: w.booking, seats: Number(w.seats) - stay.filter(p => p.bookingId === w.booking).length })).filter(w => w.seats > 0)
  if (short.length) {
    const taken = teams.map(x => ({ id: x.id, taken: stay.filter(p => p.teamId === x.id).length }))
    const seated = seatTeams(short, taken, people)
    for (const w of short) {
      const left = w.seats - seated.filter(s => s.booking === w.booking).reduce((n, s) => n + s.seats, 0)
      for (let i = 0; i < left; i++) {
        const inTeam = (id: string) => taken.find(x => x.id === id)!.taken + seated.filter(s => s.team === id).reduce((n, s) => n + s.seats, 0)
        seated.push({ booking: w.booking, team: [...teams].sort((a, b) => inTeam(a.id) - inTeam(b.id))[0]!.id, seats: 1 })
      }
    }
    await tx.insert(huntPlayer).values(seated.flatMap(s => Array.from({ length: s.seats }, () => ({ huntId: h.id, teamId: s.team, bookingId: s.booking }))))
  }
  if (gone.length || short.length) await tx.update(hunt).set({ version: sql`${hunt.version} + 1` }).where(eq(hunt.id, h.id))
  return gone.length + short.length > 0
}
/** The same, by itself. Not in a transaction that holds a day's places: a row here takes its booking's lock, which a payment landing holds while it waits for them */
export const matchSeatsOf = (huntId: string) => getAdminDB().transaction(async (tx) => {
  const [h] = await tx.select().from(hunt).where(eq(hunt.id, huntId)).for('update')
  return h ? await matchSeats(tx, h) : false
})

/** What a booking's link shows a phone that hasn't a place yet. Built field by field: first names of the booking's own people, and nobody's contact */
export interface EntryView {
  entry: 'join' | 'in' | 'early' | 'gone' | 'over'
  title: string | null
  startsAt: string
  endsAt: string
  tickets: number
  /** Who is in already; `id` takes that place over on a new phone once every ticket is in */
  people: Array<{ id: string, firstName: string }>
}
export async function entryView(e: Entry): Promise<EntryView> {
  const at = (hhmm: string) => startsAt(e.ticket.onDate, hhmm).toISOString()
  const base = { title: e.hunt?.title ?? null, startsAt: at(e.ticket.starts), endsAt: at(e.ticket.ends), tickets: e.tickets, people: [] as EntryView['people'] }
  if (!e.tickets) return { entry: 'gone', ...base }
  if (!e.hunt) return { entry: 'early', ...base }
  const state = stateOf(e.hunt)
  if (state === 'off' || state === 'over') return { entry: 'over', ...base }
  const rows = await getAdminDB().select({ id: huntPlayer.id, firstName: huntPlayer.firstName }).from(huntPlayer).where(and(eq(huntPlayer.huntId, e.hunt.id), eq(huntPlayer.bookingId, e.booking.id), sql`${huntPlayer.adultAt} is not null`)).orderBy(asc(huntPlayer.adultAt))
  const people = rows.map(r => ({ id: r.id, firstName: r.firstName ?? 'Guest' }))
  return { entry: people.length >= e.tickets ? 'in' : 'join', ...base, people }
}

/**
 * Takes a place: the next free one on the booking, or `as`, one taken before,
 * when every ticket is in and a phone was changed. Nobody gets a key without
 * the yes to 18 or over, whose day and wording are kept (D383). Somebody who
 * says no never reaches here, and nothing is kept of it.
 */
export async function takeSeat(e: Entry, ask: { name: string, adult: string, as?: string }): Promise<{ token: string }> {
  const name = cleanPlayerName(ask.name)
  if (!ask.as && !name) throw refuse(422, 'Give a first name: letters only, up to 30.')
  if (ask.adult !== HUNT_ADULT_VERSION) throw refuse(409, 'The words changed while this was open. Load the page again.')
  if (!e.tickets) throw refuse(409, 'This booking has no places now. Ask whoever sent you the link.')
  if (!e.hunt) throw refuse(409, 'The lobby isn\'t open yet. This link will work once it is.')
  const token = newMemberToken()
  await getAdminDB().transaction(async (tx) => {
    const [h] = await tx.select().from(hunt).where(eq(hunt.id, e.hunt!.id)).for('update')
    const state = h && stateOf(h)
    if (!h || state === 'off' || state === 'over') throw refuse(409, 'This hunt is over.')
    await matchSeats(tx, h)
    const theirs = and(eq(huntPlayer.huntId, h.id), eq(huntPlayer.bookingId, e.booking.id))
    const [free] = await tx.select({ id: huntPlayer.id, was: huntPlayer.firstName }).from(huntPlayer).where(and(theirs, isNull(huntPlayer.adultAt))).orderBy(asc(huntPlayer.createdAt), asc(huntPlayer.id)).limit(1)
    if (!free && !ask.as) throw refuse(409, 'Every ticket on this booking is in.')
    if (free && ask.as) throw refuse(409, 'There is a place free on this booking: take that one.')
    const [seat] = free ? [free] : await tx.select({ id: huntPlayer.id, was: huntPlayer.firstName }).from(huntPlayer).where(and(theirs, eq(huntPlayer.id, ask.as!))).limit(1)
    if (!seat) throw refuse(404, 'That name isn\'t on this booking.')
    const now = new Date()
    // Whoever holds the phone now says the safety lines again
    await tx.update(huntPlayer).set({ firstName: name ?? seat.was, adultAt: now, adultVersion: HUNT_ADULT_VERSION, readyAt: null, safetyVersion: null, tokenHash: hashToken(token) }).where(eq(huntPlayer.id, seat.id))
    await tx.update(hunt).set({ version: sql`${hunt.version} + 1` }).where(eq(hunt.id, h.id))
  })
  return { token }
}

/**
 * Names and keys gone from hunts by the ticket that are long over, and from a
 * booking whose guest asked to be forgotten; the day somebody said 18 or over
 * stays, with nobody's name on it (D383). Marshals, teams' names and the rest
 * as for a plan's hunt (`forgetHunts()`).
 */
async function forgetTicketHunts(now: Date): Promise<void> {
  const db = getAdminDB()
  const eras = await retentionEras()
  const ended = await db.select({ id: hunt.id, endsAt: hunt.endsAt, createdAt: hunt.createdAt }).from(hunt).where(and(isNotNull(hunt.ticketId), lte(hunt.endsAt, now), sql`${hunt.marshals} <> '[]'::jsonb`))
  const old = ended.filter(h => h.endsAt.getTime() + eraAt(eras, h.createdAt).planDays * 86_400_000 < now.getTime()).map(h => h.id)
  await db.transaction(async (tx) => {
    if (old.length) {
      await tx.update(huntPlayer).set({ firstName: null, tokenHash: null }).where(inArray(huntPlayer.huntId, old))
      await tx.update(huntTeam).set({ name: sql`'Team ' || (${huntTeam.idx} + 1)` }).where(inArray(huntTeam.huntId, old))
      await tx.update(hunt).set({ marshals: [], crossingMarshal: null, keepAway: null, prize: null, stoppedReason: sql`case when ${hunt.stoppedAt} is null then null else 'Called off' end` }).where(inArray(hunt.id, old))
    }
    await tx.execute(sql`update hunt_player p set first_name = null, token_hash = null from booking b where b.id = p.booking_id and b.forgotten_at is not null and (p.first_name is not null or p.token_hash is not null)`)
  })
}
/** The job's part: places follow the bookings until the start, and each hunt's people are forgotten as long after it as a shared plan's (System → Guests and data) */
export async function tidyTicketHunts(now = new Date()): Promise<void> {
  const open = await getAdminDB().select({ id: hunt.id }).from(hunt).where(and(isNotNull(hunt.ticketId), isNull(hunt.stoppedAt), gt(hunt.endsAt, now)))
  for (const { id } of open) await matchSeatsOf(id).catch((err) => { console.error(`[hunt-tickets] Places not matched: ${String((err as { cause?: Error }).cause?.message ?? (err as Error).message).split('\n')[0]!.slice(0, 160)}`) })
  await forgetTicketHunts(now)
}
