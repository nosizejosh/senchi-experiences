#!/usr/bin/env node
/**
 * The job worker does its work on time without asking the database all day
 * (#1241, D465), against a running server nobody is using and its database:
 * every queue wakes its worker; every job that runs each minute runs again,
 * within its minute; a job a guest waits on starts within two seconds; and
 * the database answers a few hundred statements a minute, not the 1,100 of
 * pg-boss's own 2-second asking, which was 440 MB a day out of Supabase.
 *
 * Usage: node scripts/job-pace-check.mjs
 * Needs NUXT_DATABASE_URL and the server running with pg-boss. Refuses to run
 * when NODE_ENV=production.
 */
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { runJob, waitFor } from './lib/money-test.mjs'

requireFreshBuild('http://localhost:3000')
const url = process.env.NUXT_DATABASE_URL
if (process.env.NODE_ENV === 'production' || !url) {
  console.error(url ? 'Refusing to run with NODE_ENV=production' : 'NUXT_DATABASE_URL must be set')
  process.exit(2)
}
/** Statements a minute with nobody there: about 250 after D465, 525 just after a first start. Before it never under 1,082, the asking alone */
const MOST = 800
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

  // Statements each count as one transaction here; the counts reach the view within a second or so of each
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
  // At least a minute of it, however soon they ran
  const to = await waitFor(commits, c => c.at - from.at >= 60, { ceilingMs: 70_000, everyMs: 5_000 })
  const perMinute = Math.round((to.n - from.n) / (to.at - from.at) * 60)
  check(perMinute < MOST, `the database answered ${perMinute} statements a minute with nobody there (under ${MOST})`)

  // A payment the guest came back from, with a reference that is nobody's: the job looks, finds nothing and ends
  const at = Date.now()
  await runJob(db, boss, 'payments.verify', { reference: 'JOB-PACE-CHECK-1' }, { ceilingMs: 15_000 }).catch(err => console.log(`     ${err.message}`))
  const { rows: [job] } = await db.query(`SELECT extract(epoch FROM started_on - created_on)::float AS wait FROM pgboss.job WHERE name = 'payments.verify' AND data->>'reference' = 'JOB-PACE-CHECK-1' AND created_on > to_timestamp($1) ORDER BY created_on DESC LIMIT 1`, [at / 1000 - 5])
  check(job?.wait != null && job.wait < 2, `a payment a guest waits on is looked at after ${job?.wait?.toFixed(2) ?? 'no'} s (under 2)`)
}
finally {
  await db.query(`DELETE FROM pgboss.job WHERE name = 'payments.verify' AND data->>'reference' = 'JOB-PACE-CHECK-1'`)
  await boss.stop({ graceful: false })
  await db.end()
}
if (fails) { console.error(`${fails} job pace check(s) failed`); process.exit(1) }
console.log('All job pace checks passed')
