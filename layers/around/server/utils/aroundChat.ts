import { and, asc, count, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { aroundAsk, aroundBlock, aroundMessage, aroundPerson, aroundReport, aroundTable, booking, bookingLine, groupPlan, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { CHAT_MOST, cleanChat, REPORT_REASONS, type LeftOut, type ReportReason } from '../../shared/utils/aroundChat'
import { AROUND_RULES, type AroundRules } from '../../shared/utils/aroundRules'
import { blockedPairs, hiddenPeople, hostsOffering, keysOf, notOffered, refuse, regionsOf, seenAs, TRIP, tripOf, type Hidden, type PersonRow, type Seen, type Trip, type Tx } from './aroundPeople'
import { tellReports } from './aroundReports'

/**
 * The chat between two people after a yes (#982, D409): it lasts while the
 * yes does and both are around. Closed, it can still be read, blocked and
 * reported by either, until the trip's people are forgotten.
 *
 * What one is told of the other is `seenAs()` while it is open, and the first
 * name alone once it isn't. It never says why the other has gone: turned off,
 * cancelled, hidden and having blocked you all read the same.
 */
export interface ChatCard { id: string, firstName: string, open: boolean, unread: number }
export interface ChatView {
  id: string
  firstName: string
  /** While it is open: who they are, as anywhere here, and what the yes was for */
  who: Seen | null
  about: { what: string, date: string, time: string } | null
  open: boolean
  /** Why it is closed: my own doing, the seat gone, or they aren't around any more */
  closed: 'blocked' | 'reported' | 'mine' | 'seat' | 'gone' | null
  /** I have blocked them, reported or not */
  blocked: boolean
  /** My report waits, and they are out of sight until it is read */
  hidden: boolean
  messages: Array<{ id: string, mine: boolean, text: string, left: LeftOut[], at: string }>
}
/** The newest a chat shows; older ones are kept for a report */
const SHOWN = 200

const asker = alias(aroundPerson, 'asker')
const opener = alias(aroundPerson, 'opener')
type Ask = typeof aroundAsk.$inferSelect
interface Pair { ask: Ask, line: { what: string, date: string, time: string }, /** The table is open and its stop still on */ standing: boolean, asker: PersonRow, opener: PersonRow }
/** The asks a person is one side of that have ever had a yes, whatever became of it since */
const pairsOf = (personId: string, askId?: string): Promise<Pair[]> => getAdminDB()
  .select({ ask: aroundAsk, line: { what: bookingLine.label, date: bookingLine.onDate, time: bookingLine.startTime }, standing: sql<boolean>`${aroundTable.closedAt} is null and ${bookingLine.status} in ('held', 'accepted', 'quoted')`, asker, opener })
  .from(aroundAsk).innerJoin(aroundTable, eq(aroundTable.id, aroundAsk.tableId)).innerJoin(bookingLine, eq(bookingLine.id, aroundTable.lineId))
  .innerJoin(asker, eq(asker.id, aroundAsk.personId)).innerJoin(opener, eq(opener.id, aroundTable.personId))
  .where(and(
    or(eq(aroundAsk.personId, personId), eq(aroundTable.personId, personId)),
    isNotNull(aroundAsk.firstYesAt),
    ...(askId ? [eq(aroundAsk.id, askId)] : [])
  )).orderBy(asc(aroundAsk.createdAt)) as unknown as Promise<Pair[]>

async function tripsOf(ids: string[]): Promise<Map<string, Trip>> {
  if (!ids.length) return new Map()
  const rows = await getAdminDB().select(TRIP).from(booking).leftJoin(theme, eq(theme.id, booking.themeId)).leftJoin(groupPlan, eq(groupPlan.id, booking.groupPlanId)).where(inArray(booking.id, ids))
  return new Map(rows.map(r => [r.id, r]))
}

interface Side { pair: Pair, them: PersonRow, theirTrip: Trip | undefined, state: 'open' | 'mine' | 'seat' | 'gone' }
/** Each chat of one person, with whether it is open */
async function sidesOf(me: PersonRow, trip: Trip, rules: AroundRules, hidden: Hidden, askId?: string): Promise<Side[]> {
  const pairs = await pairsOf(me.id, askId)
  if (!pairs.length) return []
  const them = (p: Pair) => p.asker.id === me.id ? p.opener : p.asker
  const trips = await tripsOf(pairs.map(p => them(p).bookingId))
  const hosts = await hostsOffering([trip.hostId, ...[...trips.values()].map(t => t.hostId)])
  const apart = await blockedPairs()
  const here = (p: PersonRow, t: Trip | undefined) => !!t && !p.offAt && !p.forgottenAt && !notOffered(t, rules, hosts, hidden)
  return pairs.map((pair) => {
    const other = them(pair)
    const theirTrip = trips.get(other.bookingId)
    const state = !here(me, trip) ? 'mine' : !here(other, theirTrip) || apart(trip, theirTrip!) ? 'gone' : pair.ask.answer !== 'yes' || pair.ask.withdrawnAt || !pair.standing ? 'seat' : 'open'
    return { pair, them: other, theirTrip, state }
  })
}
const readAt = (pair: Pair, me: PersonRow) => pair.asker.id === me.id ? pair.ask.askerReadAt : pair.ask.openerReadAt

/** For the page's list: whose chats these are, and what is new in those still open */
export async function chatsOf(me: PersonRow, trip: Trip, rules: AroundRules, hidden: Hidden): Promise<ChatCard[]> {
  const sides = await sidesOf(me, trip, rules, hidden)
  const db = getAdminDB()
  return await Promise.all(sides.map(async (s) => {
    const since = readAt(s.pair, me)
    const [n] = s.state === 'open'
      ? await db.select({ n: count() }).from(aroundMessage).where(and(eq(aroundMessage.askId, s.pair.ask.id), ne(aroundMessage.personId, me.id), ...(since ? [gt(aroundMessage.createdAt, since)] : [])))
      : []
    return { id: s.pair.ask.id, firstName: s.them.firstName, open: s.state === 'open', unread: n?.n ?? 0 }
  }))
}

/** Me and one of my chats; 404 for anyone else's, whatever is asked of it */
async function mine(bookingId: string, askId: string) {
  const none = refuse(404, 'Chat not found')
  const trip = await tripOf(bookingId)
  const [me] = await getAdminDB().select().from(aroundPerson).where(and(eq(aroundPerson.bookingId, bookingId), isNull(aroundPerson.forgottenAt))).limit(1)
  if (!trip || !me) throw none
  const [side] = await sidesOf(me, trip, await rulesNow(AROUND_RULES), await hiddenPeople(), askId)
  if (!side) throw none
  return { trip, me, side }
}

export async function chatView(bookingId: string, askId: string): Promise<ChatView> {
  const db = getAdminDB()
  const { me, side: { pair, them, theirTrip, state } } = await mine(bookingId, askId)
  const newest = await db.select().from(aroundMessage).where(eq(aroundMessage.askId, askId)).orderBy(sql`${aroundMessage.createdAt} desc, ${aroundMessage.id} desc`).limit(SHOWN)
  const open = state === 'open'
  const [reported] = open ? [] : await db.select({ outcome: aroundReport.outcome, hides: aroundReport.hides }).from(aroundReport).where(and(eq(aroundReport.askId, askId), eq(aroundReport.byPersonId, me.id))).orderBy(sql`${aroundReport.createdAt} desc`).limit(1)
  const [blocked] = open ? [] : await db.select({ id: aroundBlock.id }).from(aroundBlock).where(and(eq(aroundBlock.byPersonId, me.id), eq(aroundBlock.aboutPersonId, them.id))).limit(1)
  const area = open && theirTrip ? (await regionsOf([theirTrip])).get(theirTrip.id) ?? '' : ''
  return {
    id: askId,
    firstName: them.firstName,
    who: open && theirTrip ? seenAs(them, theirTrip, area) : null,
    about: open ? pair.line : null,
    open,
    closed: open ? null : reported && !reported.outcome ? 'reported' : blocked ? 'blocked' : state as 'mine' | 'seat' | 'gone',
    blocked: !!blocked,
    hidden: !!reported && !reported.outcome && reported.hides,
    messages: newest.reverse().map(m => ({ id: m.id, mine: m.personId === me.id, text: m.body, left: m.leftOut, at: m.createdAt.toISOString() }))
  }
}

export type ChatAct =
  | { do: 'say', id: string, text: string }
  | { do: 'read' }
  | { do: 'block' }
  | { do: 'report', reason: string, message: string | null }

/** One thing said or done in a chat, under the ask's lock, so that nothing is said after a block */
export async function chatAct(bookingId: string, askId: string, a: ChatAct): Promise<void> {
  const db = getAdminDB()
  const { trip, me, side: { pair, them, theirTrip, state } } = await mine(bookingId, askId)
  if (a.do === 'read') {
    await db.update(aroundAsk).set(pair.asker.id === me.id ? { askerReadAt: new Date() } : { openerReadAt: new Date() }).where(eq(aroundAsk.id, askId))
    return
  }
  /** The two people's rows, then the ask: the order everything here takes them in, so that a report never meets a Turn off the other way round */
  const lock = async (tx: Tx) => {
    await tx.select({ id: aroundPerson.id }).from(aroundPerson).where(inArray(aroundPerson.id, [me.id, them.id])).orderBy(asc(aroundPerson.id)).for('key share')
    const [now] = await tx.select({ answer: aroundAsk.answer, withdrawnAt: aroundAsk.withdrawnAt }).from(aroundAsk).where(eq(aroundAsk.id, askId)).for('update')
    return now
  }
  if (a.do === 'say') {
    if (state !== 'open') throw refuse(409, 'This chat is closed.')
    if (a.text.trim().length > CHAT_MOST) throw refuse(422, `Keep it to ${CHAT_MOST} letters.`)
    const { text, left } = cleanChat(a.text)
    if (!text) throw refuse(422, 'Write something first.')
    await db.transaction(async (tx) => {
      const now = await lock(tx)
      const [kept] = await tx.select({ id: aroundBlock.id }).from(aroundBlock).where(or(and(eq(aroundBlock.byPersonId, me.id), eq(aroundBlock.aboutPersonId, them.id)), and(eq(aroundBlock.byPersonId, them.id), eq(aroundBlock.aboutPersonId, me.id)))).limit(1)
      if (now?.answer !== 'yes' || now.withdrawnAt || kept) throw refuse(409, 'This chat is closed.')
      await tx.insert(aroundMessage).values({ id: a.id, askId, personId: me.id, body: text, leftOut: left }).onConflictDoNothing({ target: aroundMessage.id })
    })
    return
  }
  if (a.do === 'report' && !Object.hasOwn(REPORT_REASONS, a.reason)) throw refuse(422, 'Say what happened.')
  const [byKeys, aboutKeys] = [keysOf(trip), theirTrip ? keysOf(theirTrip) : []]
  const made = await db.transaction(async (tx) => {
    await lock(tx)
    await tx.insert(aroundBlock).values({ byPersonId: me.id, aboutPersonId: them.id, byKeys, aboutKeys }).onConflictDoNothing()
    if (a.do !== 'report') return null
    // Only a message of theirs, in this chat
    const [m] = a.message ? await tx.select({ id: aroundMessage.id }).from(aroundMessage).where(and(eq(aroundMessage.id, a.message), eq(aroundMessage.askId, askId), eq(aroundMessage.personId, them.id))) : []
    // One more by someone whose last report about them came to nothing is read, and hides nobody
    const [cleared] = await tx.select({ id: aroundReport.id }).from(aroundReport).where(and(eq(aroundReport.byPersonId, me.id), eq(aroundReport.aboutPersonId, them.id), eq(aroundReport.outcome, 'back'))).limit(1)
    const [r] = await tx.insert(aroundReport).values({ askId, messageId: m?.id ?? null, byPersonId: me.id, aboutPersonId: them.id, aboutKeys, hides: !cleared, reason: a.reason as ReportReason }).onConflictDoNothing().returning({ id: aroundReport.id })
    return r?.id ?? null
  })
  if (!made) return
  await logAuditEvent({ category: 'platform', action: 'around.reported', targetType: 'around_report', targetId: made, status: 'success', details: JSON.stringify({ reason: (a as { reason: string }).reason, by: trip.code }) })
  await tellReports()
}

/** Whether a report that nobody has read yet rests on these bookings' chats: they aren't cleared before it is */
export async function reportWaitingOn(bookingIds: string[]): Promise<boolean> {
  if (!bookingIds.length) return false
  const people = getAdminDB().select({ id: aroundPerson.id }).from(aroundPerson).where(inArray(aroundPerson.bookingId, bookingIds))
  const [r] = await getAdminDB().select({ id: aroundReport.id }).from(aroundReport).where(and(isNull(aroundReport.outcome), isNotNull(aroundReport.askId), or(inArray(aroundReport.byPersonId, people), inArray(aroundReport.aboutPersonId, people)))).limit(1)
  return !!r
}
