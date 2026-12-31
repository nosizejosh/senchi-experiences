import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { dutyDay, dutyPerson, member, user as userTable } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { onTheTeam } from '~~/server/utils/teamGate'
import { trace } from '../../../activity/server/utils/trace'
import { platformOrg } from '../../../field/server/utils/scoutAccess'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { dutyOrder } from '../../shared/utils/dutyOrder'

/**
 * The duty roster (#1112, D475): 82Brands' own people, in the order they are
 * called, with a day of its own where the order is swapped. Kept as rows, not
 * in the environment, so it is changed from the page and every change says who
 * and why. A number is read only to call it, and by sys-admins on the page.
 */
export type DutyPerson = typeof dutyPerson.$inferSelect
type Db = Pick<ReturnType<typeof getAdminDB>, 'select'>
const problem = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

const onRoster = (db: Db = getAdminDB()) => db.select().from(dutyPerson).where(and(isNull(dutyPerson.endedAt), isNotNull(dutyPerson.userId))).orderBy(asc(dutyPerson.position), asc(dutyPerson.id))

/** Who is called on a day, first called first */
export async function onDuty(day: string): Promise<DutyPerson[]> {
  // Someone who has left the team since is never called: the roster says so when it is opened
  const team = new Set((await mayBeOn()).map(p => p.id))
  const people = (await onRoster()).filter(p => team.has(p.userId!))
  const [own] = await getAdminDB().select().from(dutyDay).where(eq(dutyDay.onDate, day)).limit(1)
  return dutyOrder(people, day, own?.people).map(id => people.find(p => p.id === id)!)
}

/** Whose place it is to open the board: a sys-admin, or someone of 82Brands' team who is on the roster. Read from the database each time, so taking someone off works at once */
export async function mayWorkTripDays(user: { id: string, role?: string | null }): Promise<boolean> {
  if (isSystemAdmin(user.role)) return true
  const [r] = await getAdminDB().select({ id: dutyPerson.id }).from(dutyPerson)
    .innerJoin(member, and(eq(member.userId, dutyPerson.userId), eq(member.organizationId, dutyPerson.organizationId)))
    .where(and(eq(dutyPerson.userId, user.id), isNull(dutyPerson.endedAt), onTheTeam)).limit(1)
  return !!r
}
export async function requireDuty(event: H3Event) {
  const user = await requireAuth(event)
  if (!await mayWorkTripDays(user)) throw createError({ statusCode: 403, statusMessage: 'Forbidden', message: 'Only whoever is on the duty roster' })
  return user
}

/** Who may be put on it: sys-admins and 82Brands' own team */
export async function mayBeOn(): Promise<Array<{ id: string, name: string }>> {
  const { id: org } = await platformOrg()
  const rows = await getAdminDB().selectDistinct({ id: userTable.id, name: userTable.name }).from(userTable)
    .leftJoin(member, and(eq(member.userId, userTable.id), eq(member.organizationId, org)))
    .where(sql`${userTable.role} = 'sys-admin' or (${member.id} is not null and ${onTheTeam})`).orderBy(asc(userTable.name))
  return rows.map(r => ({ id: r.id, name: r.name || 'No name yet' }))
}

const versionOf = (people: DutyPerson[]) => people.map(p => `${p.id}@${p.updatedAt.toISOString()}`).join() || 'empty'
export interface RosterView { version: string, people: Array<{ userId: string | null, name: string, phone: string | null, weekdays: number[] }>, days: Array<{ date: string, people: Array<string | null> }>, choices: Array<{ id: string, name: string }> }
/** The roster for its page. Numbers only for who may change them */
export async function rosterView(today: string, withPhones: boolean): Promise<RosterView> {
  const people = await onRoster()
  const days = await getAdminDB().select().from(dutyDay).where(sql`${dutyDay.onDate} >= ${today}::date`).orderBy(asc(dutyDay.onDate)).limit(60)
  const user = (id: string) => people.find(p => p.id === id)
  return {
    version: versionOf(people),
    people: people.map(p => ({ userId: p.userId, name: p.name, phone: withPhones ? p.phone : null, weekdays: p.weekdays })),
    days: days.map(d => ({ date: d.onDate, people: d.people.map(user).filter(p => !!p).map(p => p!.userId) })).filter(d => d.people.length),
    choices: withPhones ? await mayBeOn() : []
  }
}

export interface RosterInput { people: Array<{ userId: string, phone: string, weekdays: number[] }>, reason: string, basedOn: string }
/** Saves the whole roster in its new order. Whoever isn't in it is off it; calls already going out keep who they began with */
export async function saveRoster(input: RosterInput, by: string) {
  const reason = input.reason.trim()
  if (reason.length < 3 || reason.length > 300) throw problem(400, 'Say why, in a few words (up to 300 characters).')
  if (new Set(input.people.map(p => p.userId)).size !== input.people.length) throw problem(422, 'Someone is on it twice.')
  const { id: org } = await platformOrg()
  const choices = await mayBeOn()
  const people = input.people.map((p, i) => {
    const who = choices.find(c => c.id === p.userId)
    if (!who) throw problem(422, 'Only 82Brands\' own team can be on duty. Add them to the team first.')
    const phone = normalisePhone(p.phone)
    if (!phone) throw problem(422, `Give ${who.name} a phone number, like 024 123 4567.`)
    const weekdays = [...new Set(p.weekdays)].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort()
    if (!weekdays.length) throw problem(422, `Choose at least one day for ${who.name}.`)
    return { userId: p.userId, name: who.name, phone, weekdays, position: i + 1 }
  })
  await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('duty_roster'))`)
    const now = await onRoster(tx)
    if (versionOf(now) !== input.basedOn) throw problem(409, 'Someone changed the roster since you opened it. Open it again to see their change.')
    const at = new Date()
    for (const p of now.filter(x => !people.some(n => n.userId === x.userId))) await tx.update(dutyPerson).set({ endedAt: at, phone: null }).where(eq(dutyPerson.id, p.id))
    for (const p of people) {
      const had = now.find(x => x.userId === p.userId)
      if (had) await tx.update(dutyPerson).set({ ...p, updatedAt: at }).where(eq(dutyPerson.id, had.id))
      else await tx.insert(dutyPerson).values({ organizationId: org, ...p })
    }
    await trace({ action: 'tripdays.roster_changed', level: 'platform', userId: by, subject: { type: 'duty_roster' }, facts: { items: people.length, itemsBefore: now.length }, words: { reason } }, tx)
  })
}

/** An account that is gone is on nobody's roster: its row ends, and its number goes */
export async function clearLeavers(): Promise<number> {
  const gone = await getAdminDB().update(dutyPerson).set({ endedAt: new Date(), phone: null }).where(and(isNull(dutyPerson.endedAt), isNull(dutyPerson.userId))).returning({ id: dutyPerson.id })
  return gone.length
}

/** One day's own order, by user; an empty list goes back to the usual one */
export async function saveDutyDay(date: string, userIds: string[], by: string) {
  const { id: org } = await platformOrg()
  await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('duty_roster'))`)
    const people = await onRoster(tx)
    const ids = userIds.map(u => people.find(p => p.userId === u)?.id)
    if (ids.some(i => !i) || new Set(ids).size !== ids.length) throw problem(422, 'Choose people who are on the roster, each once.')
    if (!ids.length) await tx.delete(dutyDay).where(and(eq(dutyDay.organizationId, org), eq(dutyDay.onDate, date)))
    else await tx.insert(dutyDay).values({ organizationId: org, onDate: date, people: ids as string[], setBy: by }).onConflictDoUpdate({ target: [dutyDay.organizationId, dutyDay.onDate], set: { people: ids as string[], setBy: by, updatedAt: new Date() } })
    await trace({ action: 'tripdays.duty_day_changed', level: 'platform', userId: by, subject: { type: 'duty_roster' }, facts: { date, items: ids.length } }, tx)
  })
}
