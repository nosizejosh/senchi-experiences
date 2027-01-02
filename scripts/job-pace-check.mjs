#!/usr/bin/env node
/**
 * The job worker does its work on time without asking the database all day
 * (#1241, D465), against a running server nobody is using and its database:
 * every queue wakes its worker; every job that runs each minute runs again,
 * within its minute; a job starts as soon as it is queued on a queue that is
 * asked only every 25 seconds, so the wake-up itself works, and six queued
 * together run one after another, not one every 25 seconds; and the database answers a few hundred statements a minute, not the 1,100 of
 * pg-boss's own 2-second asking, which was 440 MB a day out of Supabase.
 *
 * That count is of three minutes, and the lowest is judged (#1442): what asks
 * all day is in every minute, and what comes now and then is not. The first
 * holds the end of whatever ran before this check, since Postgres counts an
 * idle connection's last statements up to ten seconds late; and pg-boss's daily
 * upkeep, about 500 statements, falls five minutes after a new database's first start.
 *
 * Usage: node scripts/job-pace-check.mjs
 * Needs NUXT_DATABASE_URL and the server running with pg-boss. Refuses to run
 * when NODE_ENV=production.
 */
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { waitFor } from './lib/money-test.mjs'

requireFreshBuild('http://localhost:3000')
const url = process.env.NUXT_DATABASE_URL
if (process.env.NODE_ENV === 'production' || !url) {
  console.error(url ? 'Refusing to run with NODE_ENV=production' : 'NUXT_DATABASE_URL must be set')
  process.exit(2)
}
/** Statements a minute with nobody there: about 250 after D465, 400 on a database's first start. Before it never under 1,290, the asking alone */
const MOST = 800
/** Minutes counted, and the lowest judged: a burst now and then leaves one quiet, asking too often leaves none */
const MINUTES = 3
const REFERENCE = 'JOB-PACE-CHECK-1'
const db = new pg.Client({ connectionString: url })
await db.connect()
let fails = 0
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails++ }
const boss = new PgBoss({ connectionString: url, schema: 'pgboss', max: 1, supervise: false, schedule: false, migrate: false })
boss.on('error', () => {})
await boss.start()
try {
  const { rows: asleep } = await db.query(`SELECT name FROM pgboss.queue WHERE NOT notify AND name NOT LIKE '\\_\\_pgboss%'`)
  check(asleep.length === 0, `every queue wakes its worker when a job arrives (${asleep.length ? `not: ${asleep.map(q => q.name).join(', ')}` : 'all'})`)

  // Statements each count as one transaction here; an idle connection's reach the view up to ten seconds after
  const commits = async () => (await db.query(`SELECT xact_commit::float AS n, extract(epoch FROM clock_timestamp())::float AS at, now() AS t FROM pg_stat_database WHERE datname = current_database()`)).rows[0]
  const from = await commits()
  const { rows: every } = await db.query(`SELECT name FROM pgboss.schedule WHERE cron = '* * * * *' ORDER BY name`)
  check(every.length >= 8, `${every.length} jobs run each minute`)
  const runs = async () => (await db.query(`
    SELECT name, max(extract(epoch FROM started_on - date_trunc('minute', created_on)))::float AS late FROM pgboss.job
    WHERE name = ANY($1) AND state = 'completed' AND created_on > $2 GROUP BY name`, [every.map(s => s.name), from.t])).rows
  // Every five seconds, so this check's own reading hardly counts
  const ran = await waitFor(runs, r => r.length === every.length, { ceilingMs: 100_000, everyMs: 5_000 })
  const missing = every.filter(s => !ran.some(r => r.name === s.name)).map(s => s.name)
  check(!missing.length, `each ran again (${missing.length ? `not: ${missing.join(', ')}` : `${ran.length} of ${every.length}`})`)
  const latest = Math.max(...ran.map(r => r.late))
  check(ran.length > 0 && latest < 60, `and within its minute: the latest started ${latest.toFixed(1)} s into it`)
  // At least a minute each, one after the other, the first from before they ran
  const minutes = []
  for (let last = from; minutes.length < MINUTES;) {
    const to = await waitFor(commits, c => c.at - last.at >= 60, { ceilingMs: 70_000, everyMs: 5_000 })
    minutes.push(Math.round((to.n - last.n) / (to.at - last.at) * 60))
    last = to
  }
  const lowest = Math.min(...minutes)
  check(lowest < MOST, `the database answered ${lowest} statements a minute with nobody there (under ${MOST}; the lowest of ${minutes.join(', ')})`)

  // The payment check a guest waits on, and a sweep asked only every 25 s: under 2 s there is the wake-up, not luck.
  // Neither finds anything to do: a reference that is nobody's, and the every-minute sweep once more
  const waited = async (queue, data, n = 1) => {
    const ids = []
    for (let i = 0; i < n; i++) ids.push(await boss.send(queue, data))
    const read = async () => (await db.query(`SELECT extract(epoch FROM started_on - created_on)::float AS wait FROM pgboss.job WHERE id = ANY($1) AND state = 'completed'`, [ids])).rows
    const rows = await waitFor(read, r => r.length === n, { ceilingMs: 40_000 })
    return rows.length === n ? Math.max(...rows.map(r => r.wait)) : null
  }
  const said = w => w == null ? 'not within 40 s' : `after ${w.toFixed(2)} s`
  const verify = await waited('payments.verify', { reference: REFERENCE })
  check(verify != null && verify < 2, `a payment a guest waits on is looked at ${said(verify)} (under 2)`)
  const sweep = await waited('bookings.holds', {})
  check(sweep != null && sweep < 2, `a sweep is woken, not waited for: it started ${said(sweep)} (under 2)`)
  const six = await waited('payments.event-sweep', {}, 6)
  check(six != null && six < 10, `six jobs queued together: the last started ${said(six)} (under 10)`)
}
finally {
  await db.query(`DELETE FROM pgboss.job WHERE name = 'payments.verify' AND data->>'reference' = $1`, [REFERENCE])
  await boss.stop({ graceful: false })
  await db.end()
}
if (fails) { console.error(`${fails} job pace check(s) failed`); process.exit(1) }
console.log('All job pace checks passed')
