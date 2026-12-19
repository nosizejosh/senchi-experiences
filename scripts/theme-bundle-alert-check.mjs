#!/usr/bin/env node
/**
 * A bookable theme that loses a bundle product is told to the attention
 * addresses once, and once more after three days (#485, D265), against a
 * running server and its database. The job runs every minute. This checks
 * what it can without making a theme: a gap that is no longer a gap (a
 * stale open row for a theme and product that don't exist) is closed and
 * never told or reminded; every gap the seed really has is stored once,
 * told (in CI, where email isn't set up, marked `none` saying why), and not
 * told again by a later run; nothing but theme and product addresses is
 * stored. Removes what it made.
 *
 * Usage: node scripts/theme-bundle-alert-check.mjs
 * Needs NUXT_DATABASE_URL and the server running with pg-boss. Refuses to run
 * when NODE_ENV=production.
 */
import pg from 'pg'
import { requireFreshBuild } from './lib/fresh-build.mjs'

requireFreshBuild('http://localhost:3000')
if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const url = process.env.NUXT_DATABASE_URL
if (!url) {
  console.error('NUXT_DATABASE_URL must be set')
  process.exit(2)
}
const db = new pg.Client({ connectionString: url })
await db.connect()
const fails = []
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) fails.push(what)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const THEME = 'zz-bundle-check'
const PRODUCT = 'zz-bundle-check-gone'
try {
  // A gap told four days ago whose product no longer exists in any bundle: the job closes it, and doesn't email a reminder for it
  await db.query(
    `INSERT INTO theme_bundle_alert (id, theme_slug, product_slug, label, reason, first_seen_at, notified_via, notified_at)
     VALUES (gen_random_uuid(), $1, $2, 'Check stop', 'not published in Catalogue yet', now() - interval '5 days', 'email', now() - interval '4 days')`,
    [THEME, PRODUCT]
  )
  let row
  for (let i = 0; i < 30 && !row?.cleared_at; i++) {
    await sleep(5000)
    row = (await db.query(`SELECT * FROM theme_bundle_alert WHERE theme_slug = $1`, [THEME])).rows[0]
  }
  check(!!row?.cleared_at, 'a gap that is no longer one is closed by the next run')
  check(row?.reminded_at === null, 'and never reminded (no email for a gap that is gone)')

  // The gaps the seed really has: each stored once, told once
  const { rows: open } = await db.query(`SELECT * FROM theme_bundle_alert WHERE cleared_at IS NULL ORDER BY theme_slug, product_slug`)
  console.log(`   ${open.length} open gap(s) in the seed`)
  const keys = open.map(o => `${o.theme_slug}/${o.product_slug}`)
  check(open.length > 0, 'the seed has bundle gaps to tell (else nothing below proves the email path)')
  check(new Set(keys).size === keys.length, 'each gap is stored once')
  check(open.every(o => o.notified_at && ['email', 'none'].includes(o.notified_via)), `each is told (${open.map(o => o.notified_via).join(',') || 'none to tell'})`)
  if (open.length && !process.env.NUXT_RESEND_API_KEY) check(open.every(o => o.notified_via === 'none' && /NUXT_RESEND_API_KEY|address/.test(o.notify_error ?? '')), `without email set up they are marked not sent, saying why (${open[0]?.notify_error})`)
  check(open.every(o => o.reminded_at === null), 'none is reminded before three days')
  // One whole run after they were told (at most 75 s): nothing is told twice
  const told = open.map(o => String(o.notified_at))
  // A run that STARTED after the last gap was told: the run that told them doesn't count
  const toldBy = (await db.query(`SELECT max(notified_at) AS t FROM theme_bundle_alert WHERE cleared_at IS NULL`)).rows[0].t
  let next = 0
  for (let i = 0; i < 25 && !next; i++) {
    await sleep(3000)
    next = Number((await db.query(`SELECT count(*) FROM pgboss.job WHERE name = 'themes.bundle-alerts' AND state = 'completed' AND started_on > $1`, [toldBy ?? new Date()])).rows[0].count)
  }
  check(next > 0, 'the job ran again')
  const { rows: again } = await db.query(`SELECT * FROM theme_bundle_alert WHERE cleared_at IS NULL ORDER BY theme_slug, product_slug`)
  check(again.map(o => String(o.notified_at)).join() === told.join() && again.every(o => o.reminded_at === null), 'a later run neither tells nor reminds them again')
  check(!/@|\+233|Guest/.test(JSON.stringify(again)), 'only theme and product addresses are stored')
}
finally {
  await db.query(`DELETE FROM theme_bundle_alert WHERE theme_slug = $1`, [THEME])
  await db.end()
}
if (fails.length) {
  console.error(`${fails.length} theme bundle alert check(s) failed`)
  process.exit(1)
}
console.log('Theme bundle alerts behave')
