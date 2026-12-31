import { and, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import { basePlace, baseRead, baseTown } from '~~/server/database/schema'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import type { BasePlaceRow, BaseReadFailure, BaseTownRow } from '../../shared/utils/basePlaces'
import { BASE_RULES } from '../../shared/utils/baseRules'
import { BaseReadError, fetchBaseList, type BaseList } from './baseFetch'
import type { FieldTx } from './prospects'

/**
 * Keeps our copy of PlacesGH's list as theirs is (#1306, D482). The only
 * file that writes a row of it. The whole list is read first and then written
 * in one transaction: a read that fails or breaks off changes nothing, and
 * reading the same list twice changes nothing. What scouts do is never touched.
 */
export const BASE_READ_QUEUE = 'field.base-places'
/** A read takes about ten minutes. Past this it broke off (a deploy), and another may start */
export const BASE_READ_STALE_MS = 1_800_000
/** Rows in one statement: under what Postgres takes */
const AT_ONCE = 1000

/** Stopped by somebody taking the list out, or by another read after this one seemed dead */
class BaseReadStopped extends Error {}

const lockBase = (tx: FieldTx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('base_places'))`)

/** Opens a read, unless one is going on: null then */
async function openRead(by: string | null): Promise<string | null> {
  const db = getAdminDB()
  await db.update(baseRead).set({ status: 'stopped', endedAt: new Date() }).where(and(eq(baseRead.status, 'running'), lt(baseRead.startedAt, new Date(Date.now() - BASE_READ_STALE_MS))))
  const [row] = await db.insert(baseRead).values({ startedBy: by }).onConflictDoNothing().returning({ id: baseRead.id })
  return row?.id ?? null
}
async function failRead(id: string, reason: BaseReadFailure, by: string | null) {
  const [failed] = await getAdminDB().update(baseRead).set({ status: 'failed', reason, endedAt: new Date() }).where(and(eq(baseRead.id, id), eq(baseRead.status, 'running'))).returning({ id: baseRead.id })
  if (failed) await trace({ action: 'base_places.read_failed', level: 'platform', outcome: 'failure', userId: by, facts: { reason } })
}

/** System → Scouts' button: opens the read and hands it to the job worker */
export async function startBaseRead(by: string) {
  const id = await openRead(by)
  if (!id) throw createError({ statusCode: 409, statusMessage: 'It is being read already.' })
  try {
    const boss = await usePgBoss()
    if (!await boss.send(BASE_READ_QUEUE, { id }, { retryLimit: 1, retryDelay: 5 })) throw new Error('not queued')
  }
  catch {
    await failRead(id, 'not_kept', by)
    throw createError({ statusCode: 503, statusMessage: 'That didn\'t start. Try again in a moment.' })
  }
  return { ok: true }
}

/** The job: a read somebody opened, or the month's own. The month's throws when it fails, so the queue tries it again in an hour: nobody is there to tap */
export async function runBaseRead(given: string | null): Promise<string> {
  const db = getAdminDB()
  let id = given
  if (!id) {
    if ((await rulesNow(BASE_RULES)).monthly !== 'yes') return 'not read: the setting is off'
    // Only what a person started goes on by itself, and not once they took it out
    const [last] = await db.select({ status: baseRead.status }).from(baseRead).where(inArray(baseRead.status, ['done', 'removed'])).orderBy(desc(baseRead.startedAt), desc(baseRead.id)).limit(1)
    if (last?.status !== 'done') return 'not read: nobody has read it by hand'
    id = await openRead(null)
    if (!id) return 'not read: a read is going on'
  }
  // From now: one tried again after a server died is as new as any
  const [run] = await db.update(baseRead).set({ startedAt: new Date(), places: 0 }).where(and(eq(baseRead.id, id), eq(baseRead.status, 'running'))).returning({ by: baseRead.startedBy })
  if (!run) return 'not read: it was stopped'
  const read = id
  try {
    let last = 0
    const list = await fetchBaseList({ onPage: async (n) => {
      if (n - last < 1000) return
      last = n
      if (!(await db.update(baseRead).set({ places: n }).where(and(eq(baseRead.id, read), eq(baseRead.status, 'running'))).returning({ id: baseRead.id })).length) throw new BaseReadStopped()
    } })
    const r = await keepBaseList(read, list)
    if (!r) throw new BaseReadStopped()
    await trace({ action: 'base_places.read', level: 'platform', userId: run.by, facts: { items: list.places.length + list.towns.length, added: r.added, updated: r.changed, gone: r.gone } })
    return `${list.places.length} places and ${list.towns.length} towns: ${r.added} new, ${r.changed} changed, ${r.gone} gone, ${list.skipped} skipped`
  }
  catch (e) {
    if (e instanceof BaseReadStopped) return 'not kept: it was stopped'
    const reason = e instanceof BaseReadError ? e.reason : 'not_kept'
    await failRead(read, reason, run.by)
    if (!given) throw new BaseReadError(reason)
    // The code alone: a message can quote a row
    return `failed: ${reason}${reason === 'not_kept' ? ` (${(e as { cause?: { code?: string } }).cause?.code ?? (e as Error).name})` : ''}`
  }
}

type Counts = { added: number, changed: number, gone: number }

/** Writes a whole list in one go; null when the read was stopped meanwhile */
export async function keepBaseList(id: string, list: BaseList): Promise<Counts | null> {
  return await getAdminDB().transaction(async (tx) => {
    await lockBase(tx)
    const [run] = await tx.select({ status: baseRead.status }).from(baseRead).where(eq(baseRead.id, id)).for('update').limit(1)
    if (run?.status !== 'running') return null
    // Half a list, or none, is their trouble and not news about Ghana
    const [places, towns] = [await tx.$count(basePlace, isNull(basePlace.goneAt)), await tx.$count(baseTown, isNull(baseTown.goneAt))]
    if (!list.places.length || !list.towns.length || list.places.length * 2 < places || list.towns.length * 2 < towns) throw new BaseReadError('too_few')
    const now = new Date()
    const n: Counts = { added: 0, changed: 0, gone: 0 }
    const count = (rows: Array<{ added: boolean }>) => { for (const r of rows) n[r.added ? 'added' : 'changed']++ }
    // Only a row that differs is written, so the same list again writes nothing
    const added = sql<boolean>`(xmax = 0)`
    for (let i = 0; i < list.places.length; i += AT_ONCE) {
      count(await tx.insert(basePlace).values(list.places.slice(i, i + AT_ONCE).map((r: BasePlaceRow) => ({ ...r, readAt: now }))).onConflictDoUpdate({
        target: basePlace.id,
        set: { name: sql`excluded.name`, kind: sql`excluded.kind`, lat: sql`excluded.lat`, lng: sql`excluded.lng`, town: sql`excluded.town`, district: sql`excluded.district`, region: sql`excluded.region`, confidence: sql`excluded.confidence`, verification: sql`excluded.verification`, readAt: sql`excluded.read_at`, goneAt: null },
        setWhere: sql`base_place.gone_at is not null or (base_place.name, base_place.kind, base_place.lat, base_place.lng, base_place.town, base_place.district, base_place.region, base_place.confidence, base_place.verification) is distinct from (excluded.name, excluded.kind, excluded.lat, excluded.lng, excluded.town, excluded.district, excluded.region, excluded.confidence, excluded.verification)`
      }).returning({ added }))
    }
    for (let i = 0; i < list.towns.length; i += AT_ONCE) {
      count(await tx.insert(baseTown).values(list.towns.slice(i, i + AT_ONCE).map((r: BaseTownRow) => ({ ...r, readAt: now }))).onConflictDoUpdate({
        target: baseTown.id,
        set: { name: sql`excluded.name`, kind: sql`excluded.kind`, lat: sql`excluded.lat`, lng: sql`excluded.lng`, town: sql`excluded.town`, district: sql`excluded.district`, region: sql`excluded.region`, population: sql`excluded.population`, readAt: sql`excluded.read_at`, goneAt: null },
        setWhere: sql`base_town.gone_at is not null or (base_town.name, base_town.kind, base_town.lat, base_town.lng, base_town.town, base_town.district, base_town.region, base_town.population) is distinct from (excluded.name, excluded.kind, excluded.lat, excluded.lng, excluded.town, excluded.district, excluded.region, excluded.population)`
      }).returning({ added }))
    }
    // Gone from theirs: marked, never deleted, so one that comes back is itself again. One we couldn't read is still theirs
    for (const [table, ids] of [[basePlace, [...list.places.map(r => r.id), ...list.unread]], [baseTown, [...list.towns.map(r => r.id), ...list.unread]]] as const) {
      n.gone += (await tx.update(table).set({ goneAt: now }).where(and(isNull(table.goneAt), sql`not (${table.id} = any(${sql.param(ids)}::text[]))`)).returning({ id: table.id })).length
    }
    await tx.update(baseRead).set({ status: 'done', endedAt: new Date(), places: list.places.length, towns: list.towns.length, skipped: list.skipped, ...n }).where(eq(baseRead.id, id))
    return n
  })
}

/** Takes all of theirs out: a sys-admin with two-step sign-in. What scouts found stays, and still says which place it was: their ids never change, so read again none of those is offered. A read going on is stopped, and the monthly one waits until somebody reads it by hand */
export async function removeBasePlaces(by: string) {
  return await getAdminDB().transaction(async (tx) => {
    await lockBase(tx)
    await tx.update(baseRead).set({ status: 'stopped', endedAt: new Date() }).where(eq(baseRead.status, 'running'))
    const [places, towns] = [await tx.$count(basePlace), await tx.$count(baseTown)]
    if (!places && !towns) throw createError({ statusCode: 409, statusMessage: 'There is nothing to take out.' })
    await tx.delete(basePlace)
    await tx.delete(baseTown)
    await tx.insert(baseRead).values({ status: 'removed', startedBy: by, endedAt: new Date(), places, towns })
    await trace({ action: 'base_places.removed', level: 'platform', userId: by, facts: { items: places + towns } }, tx)
    return { places, towns }
  })
}
