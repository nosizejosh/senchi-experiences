#!/usr/bin/env node
/**
 * A partner's check running out is told twice, each once (#518, D189),
 * against a running server and its database: a check with 10 days left
 * raises one `warn` row, one running out today raises one `day` row, each
 * is told within the minute job's next runs (in CI, where email isn't set
 * up, as `none`), a check renewed with a later expiry raises nothing for
 * the old day, a later run doesn't raise or tell any of them again, and
 * the staff note is stored nowhere. With System → Reminders' "running out"
 * set to 60 days (#660, D274), a check 45 days out is raised and told too,
 * not marked as no longer due. Removes what it made.
 *
 * Usage: node scripts/check-reminder-check.mjs
 * Needs NUXT_DATABASE_URL and the server running with pg-boss. Refuses to run
 * when NODE_ENV=production.
 */
import pg from 'pg'
import { requireFreshBuild } from './lib/fresh-build.mjs'

// It has no URL argument: it works through the local server's database jobs.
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
const plus = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const NOTE = 'Reminder Note Zq'
const made = []
let deal
let rulesWas
try {
  // System → Reminders: a check counts as running out 60 days ahead (#660); the server keeps a group 15 seconds
  rulesWas = (await db.query(`SELECT value FROM platform_setting WHERE key = 'rules.reminders'`)).rows[0]?.value ?? null
  await db.query(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('rules.reminders', $1, now()) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`, [{ ...(rulesWas ?? {}), checkWarnDays: 60 }])
  await sleep(16_000)
  ;({ rows: [deal] } = await db.query(`SELECT p.id AS partnership_id, p.host_organization_id AS host, p.partner_organization_id AS partner
    FROM partnership p JOIN organization h ON h.id = p.host_organization_id WHERE h.slug = 'senchi' LIMIT 1`))
  if (!deal) throw new Error('Senchi Retreat has no partnership: run scripts/seed-catalogue.mjs first')
  const insert = async (kind, expiresOn) => {
    const { rows: [c] } = await db.query(
      `INSERT INTO partner_check (id, organization_id, partnership_id, partner_organization_id, kind, checked_on, expires_on, note)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, current_date - 300, $5, $6) RETURNING id`,
      [deal.host, deal.partnership_id, deal.partner, kind, expiresOn, NOTE]
    )
    made.push(c.id)
  }
  const warnDay = plus(10)
  const today = plus(0)
  await insert('life_jackets', warnDay)
  await insert('insurance', today)
  // A renewal: the old check's last day is no longer due, so nothing is raised for it
  await insert('boat_registration', plus(5))
  await insert('boat_registration', plus(400))
  // Only inside the 60 days System → Reminders sets
  const farDay = plus(45)
  await insert('food_hygiene', farDay)
  const keys = { warn: `warn:${deal.partner}:life_jackets:${warnDay}`, day: `day:${deal.partner}:insurance:${today}` }
  let rows = []
  const read = async () => (await db.query(`SELECT * FROM check_reminder WHERE organization_id = $1 AND partner_organization_id = $2 AND kind IN ('life_jackets', 'insurance', 'boat_registration', 'food_hygiene') AND expires_on IN ($3, $4, $5, $6)`, [deal.host, deal.partner, warnDay, today, plus(5), farDay])).rows
  let all = []
  for (let i = 0; i < 30 && !(all.length >= 3 && all.every(r => r.notified_at)); i++) {
    await sleep(5000)
    all = await read()
  }
  const far = all.find(r => r.kind === 'food_hygiene')
  check(!!far && far.stage === 'warn' && !!far.notified_at && !/no longer due/.test(far.notify_error ?? ''), `with 60 days set, a check 45 days out is raised and told, not marked no longer due (${far ? `${far.notified_via}: ${far.notify_error}` : 'not raised'})`)
  rows = all.filter(r => r.kind !== 'food_hygiene')
  const warn = rows.find(r => r.item_key === keys.warn)
  const day = rows.find(r => r.item_key === keys.day)
  check(!!warn && warn.stage === 'warn' && String(warn.expires_on).length > 0, `a check with 10 days left raised one warn reminder (got ${rows.map(r => r.item_key).join(', ')})`)
  check(!!day && day.stage === 'day', 'a check running out today raised one day reminder')
  check(rows.length === 2 && !rows.some(r => r.kind === 'boat_registration'), `a renewed check raised nothing for its old last day (${rows.length} rows)`)
  check(rows.every(r => r.notified_at && ['email', 'none'].includes(r.notified_via)), 'and both were told')
  // Sent or held by the outbox is 'email'; no email set up is 'none' with a reason, never retried every minute
  const reasons = rows.filter(r => r.notified_via === 'none').map(r => r.notify_error)
  check(reasons.every(Boolean), `each reminder not sent says why (${reasons.length} not sent: ${reasons.join(' | ')})`)
  console.log(`  ${rows.filter(r => r.notified_via === 'email').length} told by email, ${reasons.length} not sent`)
  check(!rows.some(r => String(r.notify_error ?? '').includes(NOTE)), 'the staff note is not in the reason either')
  // Wait for one whole run that started after both were told (at most 75 s), rather than a fixed minute
  const toldAt = rows.map(r => r.notified_at).sort().pop() ?? new Date()
  let next = 0
  for (let i = 0; i < 25 && !next; i++) {
    await sleep(3000)
    next = Number((await db.query(`SELECT count(*) FROM pgboss.job WHERE name = 'checks.remind' AND state = 'completed' AND started_on > $1`, [toldAt])).rows[0].count)
  }
  check(next > 0, 'the job ran again after telling them')
  const again = (await read()).filter(r => r.kind !== 'food_hygiene')
  check(again.length === 2 && again.every(a => String(a.notified_at) === String(rows.find(r => r.id === a.id)?.notified_at)), `a later run doesn't raise or tell them again (${again.length} rows)`)
}
finally {
  if (rulesWas === null) await db.query(`DELETE FROM platform_setting WHERE key = 'rules.reminders'`)
  else if (rulesWas) await db.query(`UPDATE platform_setting SET value = $1 WHERE key = 'rules.reminders'`, [rulesWas])
  await db.query(`DELETE FROM check_reminder WHERE item_key LIKE ANY (ARRAY['warn:%:life_jackets:%', 'day:%:insurance:%', '%:boat_registration:%', 'warn:%:food_hygiene:%']) AND organization_id IN (SELECT id FROM organization WHERE slug = 'senchi') AND partner_organization_id = $1`, [deal?.partner])
  if (made.length) await db.query(`DELETE FROM partner_check WHERE id = ANY($1::uuid[])`, [made])
  await db.end()
}
if (fails.length) {
  console.error(`${fails.length} check reminder check(s) failed`)
  process.exit(1)
}
console.log('Check reminders behave')
