import { and, asc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { activityDigest, activityEvent, eventWords } from '../../../../server/database/schema'
import { getAdminDB } from '../../../../server/utils/db-admin'
import { rulesEras } from '../../../../server/utils/ruleSettings'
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
/** A day is sealed once it has been over this long: what was being written at midnight has landed by then */
const SETTLED_MS = 3_600_000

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
    group by k.kept_as`)).rows as Array<{ keptAs: ActivityClass, events: number, hash: string }>
  return Object.fromEntries(rows.map(r => [r.keptAs, { events: r.events, hash: r.hash }])) as Record<ActivityClass, Totals>
}

/** A digest for every day that has been over for an hour and has none. Said in the server's log too, which is kept somewhere else */
export async function digestDays(): Promise<number> {
  const db = getAdminDB()
  // By the database's clock, which is the one that said when each was written
  const [first] = (await db.execute(sql`select coalesce((select max(day) + 1 from activity_digest), (select (min(written_at) at time zone 'UTC')::date from activity_event))::text as day,
    ((now() - make_interval(secs => ${SETTLED_MS / 1000})) at time zone 'UTC')::date::text as until`)).rows as Array<{ day: string | null, until: string }>
  let n = 0
  for (let day = first!.day; day && day < first!.until; day = nextDay(day)) {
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

/** The day's row, held until the transaction ends, so a check and a clearing never read each other half done; null once it is cleared */
async function held(tx: Tx, day: string, keptAs: ActivityClass): Promise<Totals | null> {
  const [d] = await tx.select({ events: activityDigest.events, hash: activityDigest.hash }).from(activityDigest).where(and(eq(activityDigest.day, day), eq(activityDigest.keptAs, keptAs), isNull(activityDigest.clearedAt))).for('update')
  return d ?? null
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
    const wrong = await db.transaction(async (tx) => {
      const out: Array<{ keptAs: ActivityClass, was: Totals, found: Totals }> = []
      const sealed = new Map<ActivityClass, Totals>()
      for (const c of ACTIVITY_CLASSES.filter(c => rows.some(r => r.day === day && r.keptAs === c))) {
        const d = await held(tx, day, c)
        if (d) sealed.set(c, d)
      }
      const found = await totalsOf(tx, day)
      for (const [keptAs, was] of sealed) {
        if (!same(was, found[keptAs])) out.push({ keptAs, was, found: found[keptAs] })
        else await tx.update(activityDigest).set({ checkedAt: sql`now()`, problemAt: null, problemEvents: null }).where(and(eq(activityDigest.day, day), eq(activityDigest.keptAs, keptAs)))
      }
      return out
    })
    for (const w of wrong) await doesNotMatch(day, w.keptAs, w.was, w.found)
    problems += wrong.length
  }
  return { checked: rows.length, problems: problems + await clearedStayEmpty() }
}

/** Nothing can be written on a day that is over, so a day that was cleared stays empty */
async function clearedStayEmpty(): Promise<number> {
  const db = getAdminDB()
  const back = (await db.execute(sql`
    select d.day::text as day, d.kept_as as "keptAs", count(*)::int as events from activity_event e
    join activity_digest d on d.day = (e.written_at at time zone 'UTC')::date and d.kept_as = ${KEPT_AS} and d.cleared_at is not null
    where e.written_at < (select (max(c.day) + 1)::timestamp at time zone 'UTC' from activity_digest c where c.cleared_at is not null) group by 1, 2`)).rows as Array<{ day: string, keptAs: ActivityClass, events: number }>
  await db.execute(sql`update activity_digest d set problem_at = null, problem_events = null where d.cleared_at is not null and d.problem_at is not null${back.length ? sql` and (d.day::text, d.kept_as) not in (${sql.join(back.map(b => sql`(${b.day}, ${b.keptAs})`), sql`, `)})` : sql``}`)
  for (const b of back) await doesNotMatch(b.day, b.keptAs, { events: 0, hash: '' }, { events: b.events, hash: '' })
  return back.length
}

/**
 * Takes out what is past its time, a class of a day at a time, by the period
 * it was written under, the longer one when that changed during the day. A day that isn't what its digest says stays: it is
 * evidence. The count and the hash of what went stay for good, and that it
 * went is an event.
 */
export async function clearOldEvents(now = new Date()): Promise<Record<ActivityClass, number>> {
  const db = getAdminDB()
  const gone: Record<ActivityClass, number> = { money: 0, access: 0, rest: 0 }
  const eras = await rulesEras(ACTIVITY_KEEP_RULES)
  const soonest = goesOn(today(now), -Math.min(...Object.values(ACTIVITY_FLOORS))).toISOString().slice(0, 10)
  const old = await db.select().from(activityDigest).where(and(isNull(activityDigest.clearedAt), isNull(activityDigest.problemAt), lt(activityDigest.day, soonest))).orderBy(asc(activityDigest.day))
  // A period changed in the middle of a day: the day keeps the longer of the two
  const months = (day: string, c: ActivityClass) => Math.max(ACTIVITY_FLOORS[c], ...eras.filter(r => (!r.from || r.from < new Date(dayAfter(day))) && (!r.to || r.to > new Date(`${day}T00:00:00Z`))).map(r => monthsKept(r.rules, c)))
  const over = old.filter(d => goesOn(d.day, months(d.day, d.keptAs)) <= now)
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
      const sealed = await held(tx, d.day, d.keptAs)
      // Another run got there first
      if (!sealed) return 'gone'
      const t = (await totalsOf(tx, d.day))[d.keptAs]
      if (!same(sealed, t)) return t
      // The trigger lets go only for this, only in this transaction, and only past the law's floor
      await tx.execute(sql`select set_config('activity.retention', 'on', true)`)
      const kinds = d.keptAs === 'rest' ? sql`${activityEvent.kind} not in ('money', 'access')` : eq(activityEvent.kind, d.keptAs)
      const those = and(kinds, sql`${activityEvent.writtenAt} >= ${`${d.day}T00:00:00Z`}::timestamptz and ${activityEvent.writtenAt} < ${dayAfter(d.day)}::timestamptz`)
      // The words beside them go too
      await tx.delete(eventWords).where(inArray(eventWords.eventId, tx.select({ id: activityEvent.id }).from(activityEvent).where(those)))
      await tx.delete(activityEvent).where(those)
      await tx.update(activityDigest).set({ clearedAt: now }).where(and(eq(activityDigest.day, d.day), eq(activityDigest.keptAs, d.keptAs)))
      // No day goes without the line that says so
      await trace({ action: 'activity.cleared', kind: 'system', facts: { keptAs: d.keptAs, items: d.events, date: d.day } }, tx)
      return null
    })
    if (found === 'gone') continue
    if (found) {
      await doesNotMatch(d.day, d.keptAs, d, found)
      continue
    }
    gone[d.keptAs] += d.events
    console.log(`[activity] ${d.day}: ${d.events} ${d.keptAs} events went, their time was up`)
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
  const counted = await step('counting the days', () => digestDays())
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
  const problems = await db.select({ day: activityDigest.day, keptAs: activityDigest.keptAs, events: sql<number>`case when ${activityDigest.clearedAt} is null then ${activityDigest.events} else 0 end`, found: activityDigest.problemEvents, since: activityDigest.problemAt }).from(activityDigest).where(sql`${activityDigest.problemAt} is not null`).orderBy(asc(activityDigest.day)).limit(50)
  const iso = (v: string | Date | null) => v ? new Date(v).toISOString() : null
  return { from: s!.from, to: s!.to, events: s!.events, cleared: s!.cleared, checkedAt: iso(s!.checkedAt), allCheckedSince: iso(s!.allCheckedSince), problems: problems.map(p => ({ ...p, since: p.since!.toISOString() })) }
}
