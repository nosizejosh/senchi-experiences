import { and, asc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { activityDigest, activityEvent } from '../../../../server/database/schema'
import { getAdminDB } from '../../../../server/utils/db-admin'
import { rulesEras } from '../../../../server/utils/ruleSettings'
import { eraAt } from '../../../shared/shared/utils/ruleSettings'
import { ACTIVITY_CLASSES, ACTIVITY_FLOORS, ACTIVITY_KEEP_RULES, goesOn, monthsKept, type ActivityClass } from '../../shared/utils/activityRules'
import { dayAfter } from '../../shared/utils/activityPage'
import { raiseActivityAlert } from './activityAlerts'
import { trace } from './trace'

/**
 * Looking after the event log (#1035, D425), once a night: a digest of each
 * day that is over, the digests checked again, and what is past its time
 * taken out. The only code that deletes an event; the table's trigger refuses
 * everything else, and this too before the law's floor.
 *
 * A day is the day an event was **written** (`written_at`, the database's
 * clock), so a payment found late never changes a day already counted.
 */
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
interface Totals { events: number, hash: string }

/** Checked every night; older days in turn, `CHECK_OLDER` classes of a day a night */
const CHECK_RECENT_DAYS = 31
const CHECK_OLDER = 200
/** Most classes of a day cleared in one night: a log many years old catches up over a few */
const CLEAR_MOST = 400

const nextDay = (day: string) => dayAfter(day).slice(0, 10)
const today = (now: Date) => now.toISOString().slice(0, 10)

/** A row as text, the same whatever order it is read in and however the session writes times. A column added later changes nothing while it is empty */
const ROW = sql`(jsonb_strip_nulls(to_jsonb(e) - 'change' - 'facts')::text || coalesce(e.change::text, '') || coalesce(e.facts::text, ''))`
const KEPT_AS = sql`(case e.kind when 'money' then 'money' when 'access' then 'access' else 'rest' end)`

async function totalsOf(tx: Tx, day: string): Promise<Record<ActivityClass, Totals>> {
  await tx.execute(sql`set local timezone = 'UTC'`)
  const rows = (await tx.execute(sql`
    select k.kept_as as "keptAs", count(e.id)::int as events,
      encode(sha256(coalesce(string_agg(sha256(convert_to(${ROW}, 'UTF8')), ''::bytea order by e.id), ''::bytea)), 'hex') as hash
    from (values ('money'), ('access'), ('rest')) k(kept_as)
    left join activity_event e on ${KEPT_AS} = k.kept_as and e.written_at >= ${`${day}T00:00:00Z`}::timestamptz and e.written_at < ${dayAfter(day)}::timestamptz
    group by k.kept_as`)).rows as Array<{ keptAs: ActivityClass } & Totals>
  return Object.fromEntries(rows.map(r => [r.keptAs, { events: r.events, hash: r.hash }])) as Record<ActivityClass, Totals>
}

/** A digest for every day that is over and has none. Said in the server's log too, which is kept somewhere else */
export async function digestDays(now = new Date()): Promise<number> {
  const db = getAdminDB()
  const [first] = (await db.execute(sql`select coalesce((select max(day) + 1 from activity_digest), (select (min(written_at) at time zone 'UTC')::date from activity_event))::text as day`)).rows as Array<{ day: string | null }>
  let n = 0
  for (let day = first?.day; day && day < today(now); day = nextDay(day)) {
    const t = await db.transaction(async (tx) => {
      const totals = await totalsOf(tx, day!)
      await tx.insert(activityDigest).values(ACTIVITY_CLASSES.map(keptAs => ({ day: day!, keptAs, ...totals[keptAs] }))).onConflictDoNothing()
      return totals
    })
    console.log(`[activity] ${day}: ${ACTIVITY_CLASSES.map(c => `${c} ${t[c].events} ${t[c].hash.slice(0, 16)}`).join(', ')}`)
    n++
  }
  return n
}

/** A day that isn't what its digest says: kept on the row, told to the team once, and an event of its own */
async function doesNotMatch(day: string, keptAs: ActivityClass, was: Totals, found: Totals) {
  await getAdminDB().update(activityDigest).set({ checkedAt: new Date(), problemAt: sql`coalesce(${activityDigest.problemAt}, now())`, problemEvents: found.events }).where(and(eq(activityDigest.day, day), eq(activityDigest.keptAs, keptAs)))
  console.error(`[activity] ${day} ${keptAs}: the log isn't what was written. ${was.events} events then, ${found.events} now`)
  if (await raiseActivityAlert({ key: `digest:${day}:${keptAs}`, kind: 'digest', day, count: found.events, usual: was.events })) {
    await trace({ action: 'activity.digest_mismatch', kind: 'system', outcome: 'failure', facts: { date: day, keptAs, items: found.events, itemsBefore: was.events } })
  }
}

const same = (a: Totals, b: Totals) => a.events === b.events && a.hash === b.hash

/** Every day of the last month and the older ones longest unchecked, or every day there is */
export async function checkDigests(o: { now?: Date, all?: boolean } = {}): Promise<{ checked: number, problems: number }> {
  const db = getAdminDB()
  const since = today(new Date((o.now ?? new Date()).getTime() - CHECK_RECENT_DAYS * 86_400_000))
  const kept = isNull(activityDigest.clearedAt)
  const older = o.all ? [] : (await db.select({ day: activityDigest.day }).from(activityDigest).where(and(kept, lt(activityDigest.day, since))).orderBy(asc(activityDigest.checkedAt)).limit(CHECK_OLDER)).map(d => d.day)
  const rows = await db.select().from(activityDigest).where(and(kept, o.all ? undefined : or(gte(activityDigest.day, since), older.length ? inArray(activityDigest.day, older) : undefined))).orderBy(asc(activityDigest.day))
  let problems = 0
  for (const day of new Set(rows.map(r => r.day))) {
    const found = await db.transaction(tx => totalsOf(tx, day))
    const ofDay = rows.filter(r => r.day === day)
    const right = ofDay.filter(r => same(r, found[r.keptAs])).map(r => r.keptAs)
    if (right.length) await db.update(activityDigest).set({ checkedAt: new Date(), problemAt: null, problemEvents: null }).where(and(eq(activityDigest.day, day), inArray(activityDigest.keptAs, right)))
    for (const r of ofDay.filter(r => !right.includes(r.keptAs))) {
      problems++
      await doesNotMatch(day, r.keptAs, r, found[r.keptAs])
    }
  }
  return { checked: rows.length, problems }
}

/**
 * Takes out what is past its time, a class of a day at a time, by the period
 * it was written under. A day that isn't what its digest says stays: it is
 * evidence. The count and the hash of what went stay for good, and that it
 * went is an event.
 */
export async function clearOldEvents(now = new Date()): Promise<Record<ActivityClass, number>> {
  const db = getAdminDB()
  const gone: Record<ActivityClass, number> = { money: 0, access: 0, rest: 0 }
  const days: Partial<Record<ActivityClass, string[]>> = {}
  const eras = await rulesEras(ACTIVITY_KEEP_RULES)
  const soonest = goesOn(today(now), -Math.min(...Object.values(ACTIVITY_FLOORS))).toISOString().slice(0, 10)
  const old = await db.select().from(activityDigest).where(and(isNull(activityDigest.clearedAt), isNull(activityDigest.problemAt), lt(activityDigest.day, soonest))).orderBy(asc(activityDigest.day))
  const over = old.filter(d => goesOn(d.day, Math.max(ACTIVITY_FLOORS[d.keptAs], monthsKept(eraAt(eras, new Date(dayAfter(d.day))), d.keptAs))) <= now)
  // Days nothing was written on have nothing to take out: closed together, unless something is there now, which is looked at like any other
  const closed = new Set<string>()
  const empty = over.filter(d => !d.events)
  for (let i = 0; i < empty.length; i += CLEAR_MOST) {
    const r = await db.execute(sql`
      update activity_digest d set cleared_at = ${now.toISOString()}::timestamptz
      where (d.day, d.kept_as) in (${sql.join(empty.slice(i, i + CLEAR_MOST).map(d => sql`(${d.day}::date, ${d.keptAs})`), sql`, `)})
        and not exists (select 1 from activity_event e where ${KEPT_AS} = d.kept_as and e.written_at >= d.day::timestamp at time zone 'UTC' and e.written_at < (d.day + 1)::timestamp at time zone 'UTC')
      returning d.day::text || d.kept_as as key`)
    for (const x of r.rows as Array<{ key: string }>) closed.add(x.key)
  }
  const due = over.filter(d => !closed.has(d.day + d.keptAs)).slice(0, CLEAR_MOST)
  for (const d of due) {
    const found = await db.transaction(async (tx) => {
      const t = (await totalsOf(tx, d.day))[d.keptAs]
      if (!same(d, t)) return t
      // The trigger lets go only for this, only in this transaction, and only past the law's floor
      await tx.execute(sql`select set_config('activity.retention', 'on', true)`)
      const kinds = d.keptAs === 'rest' ? sql`${activityEvent.kind} not in ('money', 'access')` : eq(activityEvent.kind, d.keptAs)
      await tx.delete(activityEvent).where(and(kinds, sql`${activityEvent.writtenAt} >= ${`${d.day}T00:00:00Z`}::timestamptz and ${activityEvent.writtenAt} < ${dayAfter(d.day)}::timestamptz`))
      await tx.update(activityDigest).set({ clearedAt: now }).where(and(eq(activityDigest.day, d.day), eq(activityDigest.keptAs, d.keptAs)))
      return null
    })
    if (found) {
      await doesNotMatch(d.day, d.keptAs, d, found)
      continue
    }
    gone[d.keptAs] += d.events
    ;(days[d.keptAs] ??= []).push(d.day)
  }
  for (const c of ACTIVITY_CLASSES) {
    if (!gone[c]) continue
    console.log(`[activity] ${gone[c]} ${c} events past their time went, ${days[c]![0]} to ${days[c]!.at(-1)}`)
    await trace({ action: 'activity.cleared', kind: 'system', facts: { keptAs: c, items: gone[c], from: days[c]![0], to: days[c]!.at(-1) } })
  }
  return gone
}

/** The night's work, in this order: a day is counted before it can be checked, and checked before it goes. One step failing doesn't keep the next from its turn */
export async function lookAfterLog(now = new Date()) {
  const failed: string[] = []
  const step = async <T>(name: string, run: () => Promise<T>): Promise<T | null> => {
    try { return await run() }
    catch (err) {
      failed.push(name)
      console.error(`[activity] ${name}: ${String((err as { cause?: Error }).cause?.message ?? (err as Error).message).slice(0, 200)}`)
      return null
    }
  }
  const counted = await step('counting the days', () => digestDays(now))
  const checked = await step('checking the days', () => checkDigests({ now }))
  const gone = await step('clearing what is past its time', () => clearOldEvents(now))
  if (failed.length) throw new Error(`Not done: ${failed.join(', ')}`)
  return { counted, ...checked, gone }
}

/** What System → Activity says about the log itself */
export async function logState() {
  const db = getAdminDB()
  const [s] = (await db.execute(sql`
    select (select min(day)::text from activity_digest where cleared_at is null) as "from", (select max(day)::text from activity_digest) as "to",
      (select max(checked_at) from activity_digest) as "checkedAt", (select min(checked_at) from activity_digest where cleared_at is null) as "allCheckedSince",
      (select coalesce(sum(events), 0)::int from activity_digest where cleared_at is null) as events, (select coalesce(sum(events), 0)::int from activity_digest where cleared_at is not null) as cleared`)).rows as Array<{ from: string | null, to: string | null, checkedAt: string | Date | null, allCheckedSince: string | Date | null, events: number, cleared: number }>
  const problems = await db.select({ day: activityDigest.day, keptAs: activityDigest.keptAs, events: activityDigest.events, found: activityDigest.problemEvents, since: activityDigest.problemAt }).from(activityDigest).where(sql`${activityDigest.problemAt} is not null`).orderBy(asc(activityDigest.day)).limit(50)
  const iso = (v: string | Date | null) => v ? new Date(v).toISOString() : null
  return { from: s!.from, to: s!.to, events: s!.events, cleared: s!.cleared, checkedAt: iso(s!.checkedAt), allCheckedSince: iso(s!.allCheckedSince), problems: problems.map(p => ({ ...p, since: p.since!.toISOString() })) }
}
