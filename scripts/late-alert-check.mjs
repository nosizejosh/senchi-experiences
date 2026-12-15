#!/usr/bin/env node
/**
 * Today items that turn red are told once (#397, D129), against a running
 * server and its database: a quote request left 2 days becomes a late_alert
 * row within the minute job's next runs, marked told (in CI, where email
 * isn't set up, as `none`); a later run doesn't raise it again; nothing about
 * the guest is stored with it. Removes what it made.
 *
 * Usage: node scripts/late-alert-check.mjs
 * Needs NUXT_DATABASE_URL and the server running with pg-boss. Refuses to run
 * when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'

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
const code = `LATE-${randomUUID().slice(0, 6).toUpperCase()}`
const NAME = 'Late Alert Guest Zq'
try {
  const { rows: [host] } = await db.query(`SELECT id FROM organization WHERE slug = 'senchi'`)
  await db.query(
    `INSERT INTO booking (id, organization_id, code, idempotency_key, request_hash, theme_slug, status, on_date, guests, contact_name, contact_phone, terms_accepted_at, created_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'x', 'team-day-out', 'requested', current_date + 30, 12, $4, '+233200000099', now(), now() - interval '2 days')`,
    [host.id, code, randomUUID(), NAME]
  )
  // The job runs every minute
  let rows = []
  for (let i = 0; i < 30 && !rows.some(r => r.notified_at); i++) {
    await sleep(5000)
    rows = (await db.query(`SELECT * FROM late_alert WHERE booking_code = $1`, [code])).rows
  }
  const r = rows[0]
  check(rows.length === 1 && r?.kind === 'quote_request' && r.item_key === `quote_request:${code}` && r.what === 'Team day-out', `a quote request 2 days old turned red and was raised once (got ${JSON.stringify(rows.map(x => ({ kind: x.kind, key: x.item_key, what: x.what })))})`)
  check(!!r?.notified_at && ['email', 'none'].includes(r?.notified_via), `and told (${r?.notified_via}${r?.notify_error ? `: ${r.notify_error}` : ''})`)
  check(!JSON.stringify(rows).includes(NAME) && !JSON.stringify(rows).includes('200000099'), 'nothing about the guest is stored with it')
  await sleep(65_000)
  rows = (await db.query(`SELECT * FROM late_alert WHERE booking_code = $1`, [code])).rows
  check(rows.length === 1 && String(rows[0].notified_at) === String(r?.notified_at), `a later run doesn't raise or tell it again (${rows.length} row)`)
}
finally {
  await db.query(`DELETE FROM late_alert WHERE booking_code = $1`, [code])
  await db.query(`DELETE FROM booking WHERE code = $1`, [code])
  await db.end()
}
if (fails.length) {
  console.error(`${fails.length} late alert check(s) failed`)
  process.exit(1)
}
console.log('Late alerts behave')
