import { createHash } from 'node:crypto'
import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm'
import { TRIP_STATUSES } from '../../../booking/shared/utils/tripCard'
import { atlasAsk, booking, bookingNote, interestSignup, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { v1Experiences } from '../../../catalogue/server/utils/v1Read'
import { WISHES_START } from '../../../booking/shared/utils/notes'
import { answeredBy, askTopics, topicsIn, wantedOf, type AskVia } from '../../shared/utils/atlasDiscovery'
import { ATLAS_DISCOVERY_RULES } from '../../shared/utils/atlasDiscoveryRules'
import { platformOrg } from './scoutAccess'

/**
 * What guests looked for and didn't find (#1111, D500). A search by the AI
 * helper that comes back empty leaves which thing on our own list it was for,
 * and a hash; wishes are read where they are, for the same list; "Tell me when"
 * is a count. Nobody's words are copied, shown or sent to a model.
 */

/** One person and one thing: the same phone asking again is the same line, and two things of one person's can't be told to be theirs */
const askerOf = (device: string, topic: string) => createHash('sha256').update(`atlas-ask:${topic}:${device}`).digest('hex')

/** Never throws, and does nothing while leads aren't looked for: a guest's answer doesn't wait on it going right */
export async function noteAsks(device: string, via: AskVia, searches: unknown[]) {
  try {
    if ((await rulesNow(ATLAS_DISCOVERY_RULES)).switch !== 'on') return
    const topics = [...new Set(searches.flatMap(askTopics))]
    if (!topics.length) return
    const { id } = await platformOrg()
    const today = new Date().toISOString().slice(0, 10)
    await getAdminDB().insert(atlasAsk).values(topics.map(topic => ({ organizationId: id, topic, asker: askerOf(device, topic), via, month: `${today.slice(0, 7)}-01`, onDate: today })))
      .onConflictDoNothing()
  }
  catch (e) {
    console.error(`[atlas-leads] an ask wasn't counted: ${(e as { cause?: { code?: string } }).cause?.code ?? (e as Error)?.name}`)
  }
}

/** Forgetting a guest (D125) takes what their chats looked for with them */
export async function forgetAsks(devices: string[], db: Pick<ReturnType<typeof getAdminDB>, 'delete'> = getAdminDB()) {
  for (const d of devices) await db.delete(atlasAsk).where(sql`${atlasAsk.asker} = encode(sha256(convert_to('atlas-ask:' || ${atlasAsk.topic} || ':' || ${d}::text, 'UTF8')), 'hex')`)
}

export async function clearAsks(askDays: number) {
  return (await getAdminDB().delete(atlasAsk).where(lte(atlasAsk.onDate, sql`current_date - ${askDays}::int`)).returning({ topic: atlasAsk.topic })).length
}

/** What enough guests want between two days that nothing on sale answers now, and how many things fewer wanted */
export async function unmetAsks(from: string, to: string, askedBy: number): Promise<ReturnType<typeof wantedOf>> {
  const db = getAdminDB()
  const [asks, notes, { experiences }] = await Promise.all([
    db.select({ topic: atlasAsk.topic, people: sql<number>`count(distinct ${atlasAsk.asker})::int` }).from(atlasAsk).where(and(gte(atlasAsk.onDate, from), lte(atlasAsk.onDate, to))).groupBy(atlasAsk.topic),
    // The guest's own note alone, which has no author (D354), on a trip that was paid for: anybody can start a booking
    db.select({ guest: sql<string>`coalesce(${booking.contactPhone}, lower(${booking.contactEmail}), ${booking.id}::text)`, body: bookingNote.body }).from(bookingNote).innerJoin(booking, eq(booking.id, bookingNote.bookingId)).where(and(inArray(booking.status, [...TRIP_STATUSES] as Array<typeof booking.$inferSelect.status>), isNull(bookingNote.authorId), sql`starts_with(${bookingNote.body}, ${WISHES_START})`, sql`${bookingNote.createdAt} >= ${from}::date and ${bookingNote.createdAt} < ${to}::date + 1`)),
    v1Experiences({}, '')
  ])
  const by = new Map<string, Set<string>>()
  for (const n of notes) for (const t of topicsIn(n.body.slice(WISHES_START.length))) by.set(t, (by.get(t) ?? new Set()).add(n.guest))
  return wantedOf(asks, [...by].map(([topic, g]) => ({ topic, people: g.size })), askedBy, topic => answeredBy(topic, experiences))
}

/** Occasions that aren't open yet, and how many asked to be told: those enough did */
export async function interestNow(askedBy: number): Promise<Array<{ occasion: string, people: number }>> {
  const rows = await getAdminDB().select({ occasion: theme.name, people: sql<number>`count(distinct coalesce(${interestSignup.phone}, lower(${interestSignup.email})))::int` }).from(interestSignup).innerJoin(theme, eq(theme.id, interestSignup.themeId))
    .where(and(isNull(interestSignup.forgottenAt), eq(theme.status, 'interest'))).groupBy(theme.name)
  return rows.filter(r => r.people >= askedBy).sort((a, b) => b.people - a.people || a.occasion.localeCompare(b.occasion))
}
