import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { aroundAsk, aroundBlock, aroundMessage, aroundPerson, aroundReport, aroundTable, booking, bookingLine } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { UPS } from '../../shared/utils/around'
import { AROUND_RULES } from '../../shared/utils/aroundRules'

/**
 * What goes of People around (#935, D387): the name, what they were up for,
 * their tables, asks and chats (#982). The day they said they are 18 or over, and the
 * wording, stay with the booking, with who they blocked and what became of a
 * report: they name nobody. A chat somebody reported waits until it is read.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export async function forgetAround(tx: Pick<Tx, 'update' | 'delete'>, bookingIds: string[]): Promise<number> {
  if (!bookingIds.length) return 0
  const people = (await tx.update(aroundPerson).set({ firstName: '', ups: [], offAt: sql`coalesce(${aroundPerson.offAt}, now())`, forgottenAt: new Date() }).where(and(inArray(aroundPerson.bookingId, bookingIds), isNull(aroundPerson.forgottenAt))).returning({ id: aroundPerson.id })).map(p => p.id)
  if (!people.length) return 0
  // An ask's messages go with it, both sides' (#982)
  await tx.delete(aroundAsk).where(inArray(aroundAsk.personId, people))
  // With the asks others made there
  await tx.delete(aroundTable).where(inArray(aroundTable.personId, people))
  return people.length
}

/** Nightly: everyone whose trip ended the setting's days ago, or longer */
export const AROUND_FORGET_QUEUE = 'around.forget'
export async function forgetOldAround(): Promise<number> {
  const { keepDays } = await rulesNow(AROUND_RULES)
  const db = getAdminDB()
  const old = await db.select({ id: aroundPerson.bookingId }).from(aroundPerson).innerJoin(booking, eq(booking.id, aroundPerson.bookingId))
    .where(and(isNull(aroundPerson.forgottenAt), sql`${booking.onDate} + coalesce(${booking.nights}, 0) <= current_date - ${keepDays}::int`,
      sql`not exists (select 1 from around_report r join around_ask a on a.id = r.ask_id join around_table t on t.id = a.table_id where r.outcome is null and ${aroundPerson.id} in (a.person_id, t.person_id))`))
  return await db.transaction(tx => forgetAround(tx, old.map(o => o.id)))
}

/** For the guest's own copy of what we hold: what they gave, never who else was there */
export async function aroundOfBookings(bookingIds: string[]) {
  if (!bookingIds.length) return []
  const db = getAdminDB()
  const people = await db.select().from(aroundPerson).where(inArray(aroundPerson.bookingId, bookingIds))
  if (!people.length) return []
  const ids = people.map(p => p.id)
  const tables = await db.select({ personId: aroundTable.personId, what: bookingLine.label, on: bookingLine.onDate, at: bookingLine.startTime, seats: aroundTable.seats, openedAt: aroundTable.createdAt, closedAt: aroundTable.closedAt }).from(aroundTable).innerJoin(bookingLine, eq(bookingLine.id, aroundTable.lineId)).where(inArray(aroundTable.personId, ids))
  // Their copy says no more than their page did (D388): what it was only after a yes, else the kind of thing
  const asks = await db.select({ personId: aroundAsk.personId, label: bookingLine.label, up: aroundTable.up, on: aroundAsk.forDate, askedAt: aroundAsk.createdAt, answer: aroundAsk.answer, withdrawnAt: aroundAsk.withdrawnAt }).from(aroundAsk).innerJoin(aroundTable, eq(aroundTable.id, aroundAsk.tableId)).innerJoin(bookingLine, eq(bookingLine.id, aroundTable.lineId)).where(inArray(aroundAsk.personId, ids))
  const said = await db.select({ personId: aroundMessage.personId, text: aroundMessage.body, at: aroundMessage.createdAt }).from(aroundMessage).where(inArray(aroundMessage.personId, ids)).orderBy(aroundMessage.createdAt)
  // What they reported, never that somebody reported them: that would say who
  const reports = await db.select({ personId: aroundReport.byPersonId, reason: aroundReport.reason, at: aroundReport.createdAt }).from(aroundReport).where(inArray(aroundReport.byPersonId, ids))
  const blocks = await db.select({ personId: aroundBlock.byPersonId, at: aroundBlock.createdAt }).from(aroundBlock).where(inArray(aroundBlock.byPersonId, ids))
  const own = <T extends { personId: string }>(list: T[], id: string) => list.filter(x => x.personId === id).map(({ personId: _p, ...x }) => x)
  return people.map(p => ({ bookingId: p.bookingId, firstName: p.firstName, upFor: p.ups, turnedOnAt: p.createdAt, turnedOffAt: p.offAt, saidOver18At: p.adultAt, toWording: p.adultVersion, tables: own(tables, p.id), wroteInChats: own(said, p.id), reported: own(reports, p.id), blockedSomeoneAt: blocks.filter(b => b.personId === p.id).map(b => b.at), asked: own(asks, p.id).map(({ label, up, ...a }) => ({ what: a.answer === 'yes' ? label : UPS.find(u => u.key === up)?.label ?? 'A table', ...a })) }))
}
