import { createHash } from 'node:crypto'
import { and, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import { placeAnswer, placeUse, roadTime } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import type { PlaceProviderId, RoadTime } from '../../shared/utils/places'

/**
 * What the place service keeps (#1270, D467), and for how long: `days` comes
 * from `PLACE_TERMS`, 0 keeps nothing and null has no end. Nothing says who
 * asked, and what was typed is there only as a hash; the places found are there
 * as the map has them, a street address among them.
 */
type Company = Exclude<PlaceProviderId, 'builtin'>
type AnswerKind = 'suggest' | 'locate' | 'reverse'
export type PlaceUseKind = AnswerKind | 'roads'

const DAY_MS = 86_400_000
const until = (days: number | null) => days === null ? null : new Date(Date.now() + days * DAY_MS)
const hashed = (key: string) => createHash('sha256').update(key).digest('hex')

export async function keptAnswer<T>(provider: Company, kind: AnswerKind, key: string, days: number | null): Promise<T | null> {
  if (days === 0) return null
  const [row] = await getAdminDB().select({ answer: placeAnswer.answer }).from(placeAnswer)
    .where(and(eq(placeAnswer.provider, provider), eq(placeAnswer.kind, kind), eq(placeAnswer.key, hashed(key)), or(isNull(placeAnswer.expiresAt), gt(placeAnswer.expiresAt, new Date())))).limit(1)
  return (row?.answer as T | undefined) ?? null
}
export async function keepAnswer(provider: Company, kind: AnswerKind, key: string, answer: unknown, days: number | null): Promise<void> {
  if (days === 0) return
  const row = { answer, expiresAt: until(days), createdAt: new Date() }
  await getAdminDB().insert(placeAnswer).values({ provider, kind, key: hashed(key), ...row }).onConflictDoUpdate({ target: [placeAnswer.provider, placeAnswer.kind, placeAnswer.key], set: row })
}

export async function keptRoads(provider: Company, from: string, to: string[], days: number | null): Promise<Map<string, RoadTime>> {
  if (days === 0 || !to.length) return new Map()
  const rows = await getAdminDB().select({ to: roadTime.toPoint, minutes: roadTime.minutes, km: roadTime.km }).from(roadTime)
    .where(and(eq(roadTime.provider, provider), eq(roadTime.fromPoint, from), inArray(roadTime.toPoint, to), or(isNull(roadTime.expiresAt), gt(roadTime.expiresAt, new Date()))))
  return new Map(rows.map(r => [r.to, { minutes: r.minutes, km: r.km }]))
}
export async function keepRoads(provider: Company, from: string, roads: Map<string, RoadTime>, days: number | null): Promise<void> {
  if (days === 0 || !roads.size) return
  await getAdminDB().insert(roadTime).values([...roads].map(([toPoint, r]) => ({ provider, fromPoint: from, toPoint, minutes: r.minutes, km: r.km, expiresAt: until(days) })))
    .onConflictDoUpdate({ target: [roadTime.provider, roadTime.fromPoint, roadTime.toPoint], set: { minutes: sql`excluded.minutes`, km: sql`excluded.km`, expiresAt: sql`excluded.expires_at`, createdAt: new Date() } })
}

const thisMonth = () => `${new Date().toISOString().slice(0, 7)}-01`

/** Look-ups this month, by company */
export async function placeUseNow(month = thisMonth()): Promise<Array<{ provider: string, count: number }>> {
  return (await getAdminDB().select({ provider: placeUse.provider, count: sql<number>`sum(${placeUse.count})::int` }).from(placeUse).where(eq(placeUse.month, month)).groupBy(placeUse.provider))
}

/**
 * Counts `n` look-ups before they are asked, and says whether they may be:
 * false once this month's would pass `most` (R39), with nothing counted. One
 * at a time across the servers, so two guests can't both take the last one.
 */
export async function takeLookups(provider: Company, kind: PlaceUseKind, n: number, most: number): Promise<boolean> {
  const month = thisMonth()
  return getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('place_use'))`)
    const [row] = await tx.select({ used: sql<number>`coalesce(sum(${placeUse.count}), 0)::int` }).from(placeUse).where(eq(placeUse.month, month))
    if ((row?.used ?? 0) + n > most) return false
    await tx.insert(placeUse).values({ month, provider, kind, count: n }).onConflictDoUpdate({ target: [placeUse.month, placeUse.provider, placeUse.kind], set: { count: sql`${placeUse.count} + ${n}` } })
    return true
  })
}

/** The nightly clear-out: what a company's terms no longer let us keep goes for good, whichever company answers now. Counts only */
export const PLACE_KEEP_QUEUE = 'places.keep'
/** OpenStreetMap's have no end, and the route is open to anyone: past this many in a table, the oldest go */
export const PLACES_KEPT_MOST = 200_000
export async function clearPastPlaces(now = new Date(), most = PLACES_KEPT_MOST): Promise<{ answers: number, roads: number }> {
  const db = getAdminDB()
  const answers = await db.delete(placeAnswer).where(lte(placeAnswer.expiresAt, now))
  const roads = await db.delete(roadTime).where(lte(roadTime.expiresAt, now))
  const oldAnswers = await db.execute(sql`delete from place_answer where ctid in (select ctid from place_answer order by created_at desc offset ${most})`)
  const oldRoads = await db.execute(sql`delete from road_time where ctid in (select ctid from road_time order by created_at desc offset ${most})`)
  return { answers: (answers.rowCount ?? 0) + (oldAnswers.rowCount ?? 0), roads: (roads.rowCount ?? 0) + (oldRoads.rowCount ?? 0) }
}
