import { and, asc, inArray, isNotNull, sql, type SQL } from 'drizzle-orm'
import { tripIncident, tripIncidentEvent } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { TROUBLE_WORDS, type IncidentKind } from '../../shared/utils/runbooks'
import { TRIP_DAY_RULES } from '../../shared/utils/tripDayRules'

/**
 * What an incident holds that is a guest's (#1292, D519): what whoever was on
 * duty typed, for their copy of their data and for forgetting them. Off until
 * Trip days' setting says otherwise.
 */
export const incidentsAreTheirs = async () => (await rulesNow(TRIP_DAY_RULES)).guestData === 'on'

type Run = Pick<ReturnType<typeof getAdminDB>, 'execute'>
const theirs = (bookingIds: string[]) => sql`b.id = any(${sql.param(bookingIds)}::uuid[])`

/** Each incident on these bookings, with what was typed about it. Never who typed it, nor a partner */
export async function incidentsOfBookings(bookingIds: string[]) {
  if (!bookingIds.length) return []
  const db = getAdminDB()
  const rows = await db.select({ id: tripIncident.id, bookingId: tripIncident.bookingId, kind: tripIncident.kind, stop: tripIncident.stop, toldAt: tripIncident.toldAt })
    .from(tripIncident).where(inArray(tripIncident.bookingId, bookingIds)).orderBy(asc(tripIncident.toldAt))
  if (!rows.length) return []
  const typed = await db.select({ incidentId: tripIncidentEvent.incidentId, what: tripIncidentEvent.what, words: tripIncidentEvent.words, facts: tripIncidentEvent.facts, at: tripIncidentEvent.at })
    .from(tripIncidentEvent).where(and(inArray(tripIncidentEvent.incidentId, rows.map(r => r.id)), isNotNull(tripIncidentEvent.words))).orderBy(asc(tripIncidentEvent.at), asc(tripIncidentEvent.id))
  return rows.map((i) => {
    const of = (what: typeof typed[number]['what']) => typed.filter(e => e.incidentId === i.id && e.what === what)
    return {
      bookingId: i.bookingId,
      kind: TROUBLE_WORDS[i.kind as IncidentKind].label,
      day: i.toldAt.toISOString().slice(0, 10),
      stop: i.stop,
      // `sent`: a channel took it, or may have. Words no channel took are still written down, so they are still given
      messagesToYou: of('message').map(e => ({ at: e.at.toISOString(), words: e.words, sent: Object.values(e.facts ?? {}).some(x => ['sent', 'unclear'].includes(String(x))) })),
      notes: of('note').map(e => ({ at: e.at.toISOString(), words: e.words })),
      refundsAsked: of('refund_asked').map(e => ({ at: e.at.toISOString(), why: e.words, amountPesewas: Number(e.facts?.amountPesewas ?? 0) })),
      howItEnded: of('closed').map(e => ({ at: e.at.toISOString(), words: e.words }))
    }
  })
}

/** Takes these bookings' incidents under their lock before a booking is written: an incident's own steps lock it first, then the booking */
export async function lockIncidentsOf(tx: Run, bookingIds: string[]): Promise<void> {
  if (bookingIds.length) await tx.execute(sql`select id from trip_incident where booking_id = any(${sql.param(bookingIds)}::uuid[]) order by id for update`)
}

/** What was typed goes; the kind, the stop, the times and whose doing it was stay. `whose` picks the bookings, as `b` */
export async function clearIncidentWords(db: Run, whose: SQL): Promise<number> {
  const events = await db.execute(sql`update trip_incident_event e set words = null from trip_incident i join booking b on b.id = i.booking_id where e.incident_id = i.id and e.words is not null and ${whose} returning e.id`)
  const incidents = await db.execute(sql`update trip_incident i set outcome = null, message = '' from booking b where b.id = i.booking_id and (i.outcome is not null or i.message <> '') and ${whose} returning i.id`)
  return events.rows.length + incidents.rows.length
}

/** In the transaction that forgets them, with its event */
export async function forgetIncidentWords(tx: Parameters<typeof trace>[1] & Run, bookingIds: string[]): Promise<number> {
  if (!bookingIds.length) return 0
  const items = await clearIncidentWords(tx, theirs(bookingIds))
  if (items) await trace({ action: 'incident.words_cleared', level: 'platform', facts: { items } }, tx)
  return items
}
