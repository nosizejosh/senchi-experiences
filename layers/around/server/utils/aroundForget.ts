import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { aroundAsk, aroundPerson, aroundTable, booking, bookingLine } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { UPS } from '../../shared/utils/around'
import { AROUND_RULES } from '../../shared/utils/aroundRules'

/**
 * What goes of People around (#935, D387): the name, what they were up for,
 * their tables and asks. The day they said they are 18 or over, and the
 * wording, stay with the booking: they name nobody.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export async function forgetAround(tx: Pick<Tx, 'update' | 'delete'>, bookingIds: string[]): Promise<number> {
  if (!bookingIds.length) return 0
  const people = (await tx.update(aroundPerson).set({ firstName: '', ups: [], offAt: sql`coalesce(${aroundPerson.offAt}, now())`, forgottenAt: new Date() }).where(and(inArray(aroundPerson.bookingId, bookingIds), isNull(aroundPerson.forgottenAt))).returning({ id: aroundPerson.id })).map(p => p.id)
  if (!people.length) return 0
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
    .where(and(isNull(aroundPerson.forgottenAt), sql`${booking.onDate} + coalesce(${booking.nights}, 0) <= current_date - ${keepDays}::int`))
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
  const own = <T extends { personId: string }>(list: T[], id: string) => list.filter(x => x.personId === id).map(({ personId: _p, ...x }) => x)
  return people.map(p => ({ bookingId: p.bookingId, firstName: p.firstName, upFor: p.ups, turnedOnAt: p.createdAt, turnedOffAt: p.offAt, saidOver18At: p.adultAt, toWording: p.adultVersion, tables: own(tables, p.id), asked: own(asks, p.id).map(({ label, up, ...a }) => ({ what: a.answer === 'yes' ? label : UPS.find(u => u.key === up)?.label ?? 'A table', ...a })) }))
}
