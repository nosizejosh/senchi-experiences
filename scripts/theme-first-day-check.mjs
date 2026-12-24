#!/usr/bin/env node
/**
 * Each occasion's own first day (#679, D294), against a production build:
 *
 * - 0084_theme_start_day.sql carries over what System → Planner had stored,
 *   and today's defaults where nothing was, run on data shaped as
 *   production's in a transaction that is rolled back;
 * - the planner opens on the theme's day, and the public planner rules no
 *   longer carry the four old fields;
 * - a sys-admin's draft changes nothing for guests until it is published;
 *   then the planner opens on the new day and the review names both days;
 * - a day that isn't a weekday is refused, and a draft without one (made
 *   before the field) keeps the live day.
 *
 *   NODE_ENV=test node scripts/theme-first-day-check.mjs [base-url]
 *
 * Needs the smoke test's environment and the catalogue seeds. Puts the theme
 * back as it was, unpublished versions and all.
 */
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { checker, person } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(H)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const { check, failures } = checker()
const db = new pg.Client({ connectionString: url })
await db.connect()
const SLUG = 'business-trip'
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
let before = null

try {
  before = (await db.query('SELECT * FROM theme WHERE slug = $1', [SLUG])).rows[0]
  if (!before) throw new Error('Seed the catalogue first')
  if ((await db.query('SELECT 1 FROM theme_draft WHERE theme_id = $1 UNION ALL SELECT 1 FROM theme_version WHERE theme_id = $1', [before.id])).rowCount) throw new Error(`${SLUG} already has a draft or a published version: this check would lose it`)

  console.log('== the migration carries over what System → Planner had')
  // The statement that moves data: the first two add the column and its check, which this database already has
  const move = readFileSync(new URL('../supabase/migrations/0084_theme_start_day.sql', import.meta.url), 'utf8').split('--> statement-breakpoint').at(-1)
  const moved = async (value) => {
    await db.query('BEGIN')
    try {
      await db.query('DELETE FROM platform_setting WHERE key = \'rules.planner\'')
      if (value) await db.query('INSERT INTO platform_setting (key, value) VALUES (\'rules.planner\', $1)', [JSON.stringify(value)])
      await db.query('UPDATE theme SET start_day = 6')
      await db.query(move)
      const rows = (await db.query('SELECT slug, start_day FROM theme')).rows
      const of = s => rows.find(t => t.slug === s)?.start_day
      const rest = new Set(rows.filter(t => !['business-trip', 'romantic-weekend', 'funeral-weekend'].includes(t.slug)).map(t => t.start_day))
      return [of('business-trip'), of('romantic-weekend'), of('funeral-weekend'), [...rest].join('/')].join(' ')
    }
    finally {
      await db.query('ROLLBACK')
    }
  }
  let got = await moved(null)
  check(got === '2 5 5 6', `nothing stored: Tuesday, Friday, Friday, Saturday (${got})`)
  got = await moved({ deckMax: 8, businessTripStart: '4', romanticWeekendStart: '6', funeralWeekendStart: '5', otherStart: '0' })
  check(got === '4 6 5 0', `stored days are carried over, a Sunday (0) included (${got})`)
  got = await moved({ deckMax: 8, businessTripStart: 'x' })
  check(got === '2 5 5 6', `a stored value that isn't a day, or none, takes the default (${got})`)

  console.log('== the planner opens on the theme\'s own day')
  const anon = person(H)
  const admin = person(H)
  const themeDay = async () => (await anon('GET', `/api/themes/${SLUG}`)).json?.startDay
  /** The weekday on the boarding pass, as the server drew it */
  const passDay = async () => /\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b/.exec((await (await fetch(`${H}/plan/${SLUG}`)).text()).replace(/<script[\s\S]*?<\/script>/g, '').replace(/,/g, ''))?.[1]
  check(await themeDay() === before.start_day && await passDay() === DAYS[before.start_day], `${SLUG}: ${DAYS[before.start_day]} in the API and on the pass (${await themeDay()}, ${await passDay()})`)
  const rules = (await anon('GET', '/api/planner-rules')).json
  check(JSON.stringify(Object.keys(rules?.deck ?? {})) === '["deckMax"]', `System → Planner's public rules carry only the deck's size (${Object.keys(rules?.deck ?? {})})`)

  console.log('== changed in System → Themes: a draft first, then published')
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmails.split(',')[0].trim(), password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const A = `/api/admin/themes/${SLUG}`
  const live = (await admin('GET', A)).json.live
  check(live.startDay === before.start_day, `the editor opens on the live day (${live.startDay})`)
  r = await admin('PUT', `${A}/draft`, { record: { ...live, startDay: 7 } })
  check(r.status === 400, `a day that isn't a weekday is refused (${r.status})`)
  const old = Object.fromEntries(Object.entries(live).filter(([k]) => k !== 'startDay'))
  r = await admin('PUT', `${A}/draft`, { record: old })
  check(r.status === 200 && r.json?.draft?.startDay === before.start_day, `a record without a first day keeps the live one (${r.status}, ${r.json?.draft?.startDay})`)
  // As a draft saved before this release sits in the table
  await db.query('UPDATE theme_draft SET data = data - \'startDay\' WHERE theme_id = $1', [before.id])
  r = await admin('GET', A)
  check(r.json?.draft?.startDay === before.start_day, `and so does a draft already waiting (${r.json?.draft?.startDay})`)
  r = await admin('PUT', `${A}/draft`, { record: { ...live, startDay: 0 } })
  check(r.status === 200 && await themeDay() === before.start_day, `a draft for Sunday reaches no guest (${await themeDay()})`)
  check((await admin('GET', `${A}/page`)).json?.startDay === 0, 'the draft\'s preview has it')
  r = await admin('POST', `${A}/publish`, { confirm: true, version: 0, draftUpdatedAt: r.json.draftUpdatedAt })
  check(r.status === 200 && r.json?.changes?.includes(`First day: ${before.start_day === 2 ? 'Tuesday' : DAYS[before.start_day]} → Sunday`), `published, and the change names both days (${r.status} ${r.json?.changes})`)
  check(await themeDay() === 0 && await passDay() === 'Sun', `the planner now opens on a Sunday (${await themeDay()}, ${await passDay()})`)
  // Back through the editor too, so the guest pages' cached copy goes with it; the versions are removed below
  r = await admin('PUT', `${A}/draft`, { fromVersion: 1 })
  r = await admin('PUT', `${A}/draft`, { record: { ...r.json.draft, startDay: before.start_day } })
  r = await admin('POST', `${A}/publish`, { confirm: true, version: 1, draftUpdatedAt: r.json.draftUpdatedAt })
  check(r.status === 200 && await themeDay() === before.start_day, `and back (${r.status}, ${await themeDay()})`)
}
catch (e) {
  check(false, `stopped: ${e?.stack ?? e}`)
}
finally {
  if (before) {
    await db.query('DELETE FROM theme_draft WHERE theme_id = $1', [before.id])
    await db.query('DELETE FROM theme_version WHERE theme_id = $1', [before.id])
    await db.query('UPDATE theme SET start_day = $2, updated_at = $3 WHERE id = $1', [before.id, before.start_day, before.updated_at])
  }
  await db.end()
}
if (failures.length) {
  console.error(`${failures.length} first-day checks failed`)
  process.exit(1)
}
console.log('All first-day checks passed')
