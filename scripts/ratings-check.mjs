#!/usr/bin/env node
/**
 * Ratings from guests who went (#742, D334), against a running server and its
 * database, on an experience made for this run:
 *
 * - only the booking's own link can rate, only after the trip, only a stop
 *   that was on it, once a booking; a cancelled trip or a funeral (#885) never;
 * - the product's page, its API and its structured data show nothing until
 *   enough have rated it, then the same average and count;
 * - after that they move only once three more bookings have rated it, in every
 *   place at once, however often others change theirs, so a look before a trip and after it says nothing about its
 *   guest (#1202, D523);
 * - words wait for a person; the ones kept private, the ones waiting, the
 *   booking and the guest's name are on no public page; phone numbers and
 *   emails are taken out before they are kept;
 * - a changed word waits again, and an answer for the old one is refused;
 * - a host can't leave out a rating; 82Brands can, with two-step sign-in;
 * - forgetting the guest clears the words and keeps the stars;
 * - the audit log never has a word of it.
 *
 * With KEEP_RATINGS=1 it leaves its product and one booking, and their
 * addresses in .rating-pages, for the accessibility gate.
 *
 * Usage: node scripts/ratings-check.mjs http://localhost:3000
 * Needs the same variables and seeds as scripts/booking-check.mjs. Removes
 * what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import pg from 'pg'
import { checker, inDays, person, withTwoStep } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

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
await readTheLog(db)
const one = async (q, v) => (await db.query(q, v)).rows[0]
const RUN = randomUUID().slice(0, 6)
const SLUG = `test-ratings-${RUN}`
const NAME = 'Ratingcheck'
const PHONE = `+23324${String(Date.now()).slice(-7)}`
const admin = person(H)
const guest = person(H)
const adminEmail = adminEmails.split(',')[0].trim()
let ip = 0
const from = () => `10.78.${Math.floor(++ip / 250)}.${ip % 250 + 1}`
const codes = []
let productId = null
let secondId
let partnerOrg
let twoStepWas = false
/** Settings this check changes, as they were */
const had = {}
let set = async () => {}

/** A booking of the experience, moved into the past as a trip that went ahead `ago` days ago */
async function went(ago = 1, status = 'paid', phone = PHONE, theme = 'lake-day-out') {
  const r = await admin('POST', '/api/bookings', { theme, date: inDays(20), guests: 1, stops: [SLUG], idempotencyKey: randomUUID(), contact: { name: `${NAME} Mensah`, phone }, acceptTerms: true }, from())
  if (r.status !== 201) throw new Error(`booking returned ${r.status} ${r.text.slice(0, 200)}`)
  codes.push(r.json.code)
  await db.query(`UPDATE booking SET on_date = $2, status = $3 WHERE code = $1`, [r.json.code, inDays(-ago), status])
  await db.query(`UPDATE booking_line SET on_date = $2, status = 'accepted' WHERE booking_id = (SELECT id FROM booking WHERE code = $1)`, [r.json.code, inDays(-ago)])
  return { code: r.json.code, token: r.json.token }
}
const see = (b, token = b.token) => guest('GET', `/api/bookings/${b.code}/ratings?token=${encodeURIComponent(token)}`, undefined, from())
const rate = (b, stars, words, product = SLUG, token = b.token) => guest('POST', `/api/bookings/${b.code}/ratings`, { token, ratings: [{ product, stars, ...(words ? { words } : {}) }] }, from())
const api = async () => (await guest('GET', `/api/experiences/${SLUG}`, undefined, from())).json
const page = async () => (await guest('GET', `/experiences/${SLUG}`, undefined, from())).text
const host = async () => (await admin('GET', '/api/host/senchi/ratings')).json
const answer = (id, body) => admin('POST', `/api/host/senchi/ratings/${id}`, body)

try {
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  twoStepWas = (await one(`SELECT two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])).two_factor_enabled === true
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE email = $1`, [adminEmail])
  const org = (await one(`SELECT organization_id FROM product WHERE slug = 'senchi-f2' LIMIT 1`))?.organization_id
  if (!org) throw new Error('Seed the catalogue first (senchi-f2 missing)')
  productId = (await one(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on)
    VALUES (gen_random_uuid(), $1, $1, $2, 'experience', 'Ratings check cruise', 'per_person', 1000, 'instant', 'published', true, true, current_date) RETURNING id`, [org, SLUG])).id
  const min = (await admin('GET', '/api/admin/rules/ratings')).json?.settings?.minRatings
  check(min === 5, `five ratings before a page shows any, by default (got ${min})`)

  console.log('== who can rate, and when')
  const first = await went()
  r = await see(first)
  check(r.status === 200 && r.json?.open === true && r.json.stops?.length === 1 && r.json.stops[0].product === SLUG && r.json.stops[0].stars === null && !('productId' in r.json.stops[0]), `the day after the trip it's open, with its stop (got ${r.status} ${JSON.stringify(r.json)?.slice(0, 160)})`)
  const other = await went()
  check((await see(first, other.token)).status === 404 && (await rate(first, 5, null, SLUG, other.token)).status === 404 && (await rate(first, 5, null, SLUG, '')).status === 404, 'another booking\'s link, or none: 404')
  check((await rate(first, 6)).status === 400 && (await rate(first, 0)).status === 400 && (await rate(first, 4.5)).status === 400, '6, 0 and 4.5 stars: 400')
  check((await rate(first, 5, null, 'senchi-f2')).status === 400, 'a stop that wasn\'t on the trip: 400')
  for (const [label, b] of [['today\'s trip', await went(0)], ['a cancelled trip', await went(1, 'cancelled')], ['a trip 31 days ago', await went(31)], ['a funeral weekend', await went(1, 'paid', PHONE, 'funeral-weekend')]]) {
    const s = await see(b)
    check(s.json?.open === false && s.json.stops.length === 0 && (await rate(b, 1)).status === 409, `${label} can't be rated (got ${JSON.stringify(s.json)})`)
  }
  // Asked a week after the trip, and rating set to close a week after it: the message's button still finds the stars (#904)
  const late = await went(8)
  set = (group, patch) => withTwoStep(db, adminEmail, async () => {
    const now = (await admin('GET', `/api/admin/rules/${group}`)).json
    had[group] ??= now.settings
    const x = await admin('PUT', `/api/admin/rules/${group}`, { settings: { ...now.settings, ...patch }, reason: 'Ratings check', basedOn: now.updatedAt })
    if (x.status !== 200) throw new Error(`${group} returned ${x.status} ${x.text.slice(0, 160)}`)
  })
  await set('ratings', { openDays: 7 })
  await set('whatsapp_messages', { reviewDays: 7 })
  r = await see(late)
  check(r.json?.open === true && r.json.until === inDays(6), `asked on the last day to rate: open for 7 days after it, to ${inDays(6)} (got ${r.json?.open} ${r.json?.until})`)
  for (const [group, was] of Object.entries(had)) {
    await set(group, was)
    delete had[group]
  }

  console.log('== nothing shows until enough have rated it')
  r = await rate(first, 5, `Lovely, the captain waited. Call ${PHONE} or ama@example.com`)
  check(r.status === 200 && r.json?.stops?.[0]?.stars === 5 && r.json.stops[0].wordsState === 'waiting', `rated, its words waiting to be read (got ${r.status} ${r.json?.stops?.[0]?.wordsState})`)
  const kept = await one(`SELECT words FROM trip_rating r JOIN booking b ON b.id = r.booking_id WHERE b.code = $1`, [first.code])
  check(kept.words === 'Lovely, the captain waited. Call [number removed] or [email removed]', `the phone number and email were taken out (got ${kept.words})`)
  await rate(first, 5, 'Lovely, the captain waited')
  check((await one(`SELECT count(*)::int AS n FROM trip_rating WHERE product_id = $1`, [productId])).n === 1, 'rating again replaces it: one a booking')
  await rate(other, 4, `${NAME} says the boat was wet`)
  const more = [await went(), await went()]
  await rate(more[0], 4)
  await rate(more[1], 5)
  let a = await api()
  let html = await page()
  check(a.rating === null && !html.includes('Guests who went') && !html.includes('AggregateRating'), `four ratings: nothing on the page, its API or its structured data (got ${JSON.stringify(a.rating)})`)
  const fifth = await went()
  await rate(fifth, 5)
  const five = [first, other, ...more, fifth].map(x => x.code)
  a = await api()
  html = await page()
  const ld = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>(.*?)<\/script>/gs)].map(m => m[1]).join(' ')
  check(JSON.stringify(a.rating) === JSON.stringify({ average: 4.6, count: 5, words: [] }), `the fifth shows 4.6 from 5, no words yet (got ${JSON.stringify(a.rating)})`)
  check(html.includes('4.6 out of 5') && /"ratingValue":\s*4\.6/.test(ld) && /"ratingCount":\s*5/.test(ld), 'the page and its structured data say the same')
  check(!html.includes('captain waited') && !html.includes('boat was wet'), 'words nobody has read aren\'t on the page')

  console.log('== in lists, on the partner\'s page and in the public API (#774, D464)')
  // The experiences and /api/v1 are kept ten minutes: saving the setting clears them, as a person at 82Brands would see
  const fresh = async () => {
    await set('ratings', { wordsShown: 5 })
    await set('ratings', { wordsShown: 6 })
    // As it was, so nothing to put back at the end
    delete had.ratings
  }
  const partnerSlug = `test-ratings-partner-${RUN}`
  partnerOrg = (await one(`INSERT INTO organization (id, name, slug, is_partner) VALUES (gen_random_uuid(), 'Ratings check partner', $1, true) RETURNING id`, [partnerSlug])).id
  await db.query(`INSERT INTO partner_profile (id, organization_id, partner_type) VALUES (gen_random_uuid(), $1, 'cruise')`, [partnerOrg])
  const deal = (await one(`INSERT INTO partnership (id, host_organization_id, partner_organization_id) VALUES (gen_random_uuid(), $1, $2) RETURNING id`, [org, partnerOrg])).id
  await db.query(`UPDATE product SET supplier_organization_id = $2, partnership_id = $3 WHERE id = $1`, [productId, partnerOrg, deal])
  // A second one, which a single guest gave one star
  secondId = (await one(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, guest_price_pesewas, booking_mode, status, rate_in_writing, terms_on_file, tested_on, partnership_id)
    VALUES (gen_random_uuid(), $1, $2, $3, 'experience', 'Ratings check walk', 'per_person', 1000, 'instant', 'published', true, true, current_date, $4) RETURNING id`, [org, partnerOrg, `${SLUG}-walk`, deal])).id
  await db.query(`INSERT INTO trip_rating (id, organization_id, booking_id, product_id, stars, words_state) SELECT gen_random_uuid(), organization_id, id, $2, 1, 'none' FROM booking WHERE code = $1`, [first.code, secondId])
  await fresh()
  const shown = JSON.stringify({ average: 4.6, count: 5 })
  const inList = async slug => (await guest('GET', '/api/experiences', undefined, from())).json.find(x => x.slug === slug)
  check(JSON.stringify((await inList(SLUG))?.rating) === shown && (await inList(`${SLUG}-walk`)) && !('rating' in await inList(`${SLUG}-walk`)), 'the list has 4.6 from 5, and nothing for the one a single guest rated')
  const v1 = (await guest('GET', `/api/v1/experiences/${SLUG}`, undefined, from())).json
  const v1List = (await guest('GET', '/api/v1/experiences', undefined, from())).json.experiences
  const v1P = (await guest('GET', `/api/v1/partners/${partnerSlug}`, undefined, from())).json
  check(JSON.stringify(v1.rating) === shown && JSON.stringify(v1List.find(x => x.slug === SLUG)?.rating) === shown && v1List.find(x => x.slug === `${SLUG}-walk`)?.rating === null, `the public API too, one and all (got ${JSON.stringify(v1.rating)})`)
  check(JSON.stringify(v1P.rating) === shown, `the partner's is its shown product's alone, never the single guest's one star (got ${JSON.stringify(v1P.rating)})`)
  const partnerHtml = async () => (await guest('GET', `/partners/${partnerSlug}`, undefined, from())).text
  html = await partnerHtml()
  check(/<b[^>]*>4\.6<\/b> out of 5, from 5 ratings of what they run/.test(html) && html.includes('4.6 out of 5, from 5 guests who went') && !html.includes('AggregateRating'), 'the partner\'s page says it, its product\'s line too, and its structured data doesn\'t')
  const stay = (await one(`SELECT id, slug FROM product WHERE slug = 'senchi-f2' ORDER BY created_at LIMIT 1`))
  const stays = async () => (await guest('GET', `/api/stays?date=${inDays(20)}&nights=2&guests=2`, undefined, from())).json.stays.find(x => x.slug === stay.slug)
  check((await stays())?.rating === null, 'a stay nobody has rated has none')
  await db.query(`INSERT INTO trip_rating (id, organization_id, booking_id, product_id, stars, shown_stars, words_state) SELECT gen_random_uuid(), organization_id, id, $2, 5, 5, 'none' FROM booking WHERE code = ANY($1) ORDER BY created_at LIMIT 5`, [codes, stay.id])
  check(JSON.stringify((await stays())?.rating) === JSON.stringify({ average: 5, count: 5 }), 'rated by five, the stays list has it')
  // The gates measure the stays list with one that is rated
  if (process.env.KEEP_RATINGS !== '1') await db.query(`DELETE FROM trip_rating WHERE product_id = $1 AND booking_id IN (SELECT id FROM booking WHERE code = ANY($2))`, [stay.id, codes])

  console.log('== they move only with several guests (#1202, D523)')
  /** What a stranger reads in each place, as one line: the page, its API and structured data, the list, the public API, the partner's page */
  const everywhere = async () => {
    const [a2, l2, v2, vp, h2, p2] = [(await api()).rating, (await inList(SLUG))?.rating, (await guest('GET', `/api/v1/experiences/${SLUG}`, undefined, from())).json.rating, (await guest('GET', `/api/v1/partners/${partnerSlug}`, undefined, from())).json.rating, await page(), await partnerHtml()]
    const said = [[a2?.average, a2?.count], [l2?.average, l2?.count], [v2?.average, v2?.count], [vp?.average, vp?.count], [/"ratingValue":\s*([\d.]+)/.exec(h2)?.[1], /"ratingCount":\s*(\d+)/.exec(h2)?.[1]], [/<b[^>]*>([\d.]+)<\/b> out of 5, from/.exec(p2)?.[1], /out of 5, from (\d+) ratings/.exec(p2)?.[1]]].map(x => x.join('/'))
    return new Set(said).size === 1 ? said[0] : said.join(' ')
  }
  const looks = [await everywhere()]
  const sixth = await went()
  await rate(sixth, 1)
  looks.push(await everywhere())
  // Three who counted already change theirs, one of them again and again
  for (const n of [1, 5, 1]) await rate(first, n, 'Lovely, the captain waited')
  await rate(other, 3, `${NAME} says the boat was wet`)
  await rate(more[0], 3)
  looks.push(await everywhere())
  check(looks.join() === '4.6/5,4.6/5,4.6/5', `a new guest's one star, then others changing theirs, one of them three times: nothing moves anywhere, before or after (got ${looks})`)
  const hostSees = (await host()).products.find(x => x.id === productId)
  check(hostSees.average === 3 && hostSees.count === 6 && hostSees.shown.average === 4.6 && hostSees.shown.count === 5 && hostSees.more === 2, `the host sees each as it comes, and what guests see (got ${JSON.stringify(hostSees)})`)
  // Left out by 82Brands while two more come, then counted again: it is the third
  const leave = body => withTwoStep(db, adminEmail, async () => answer((await host()).ratings.find(x => x.code === sixth.code).id, body))
  const wentOut = (await leave({ action: 'leave_out', reason: 'Ratings check, for a moment' })).status
  await rate(await went(), 5)
  await rate(await went(), 4)
  const withTwo = await everywhere()
  const back = (await leave({ action: 'count' })).status
  check(wentOut === 200 && back === 200 && withTwo === '4.6/5' && await everywhere() === '3.4/8', `with the third new one they move together, everywhere at once, the changed ones too (got ${withTwo}, ${await everywhere()})`)
  await rate(first, 5, 'Lovely, the captain waited')
  await rate(other, 4, `${NAME} says the boat was wet`)
  await rate(more[0], 4)
  check(await everywhere() === '3.4/8', 'three put back, nobody new: not yet')
  // Two saved at the same moment, the second of them the last one needed
  const [ninth, tenth, eleventh] = [await went(), await went(), await went()]
  await rate(ninth, 4)
  await Promise.all([rate(tenth, 5), rate(eleventh, 5)])
  check(await everywhere() === '4.3/11', `two at once: both are counted (got ${await everywhere()})`)
  // The first five alone from here, as they stood
  await db.query(`DELETE FROM trip_rating WHERE product_id = $1 AND booking_id NOT IN (SELECT id FROM booking WHERE code = ANY($2))`, [productId, five])
  await fresh()
  check(await everywhere() === '4.6/5', `back to the first five (got ${await everywhere()})`)
  // Fewer needed: a product that has them shows at once, not at its next rating
  const walk = `${SLUG}-walk`
  await db.query(`INSERT INTO trip_rating (id, organization_id, booking_id, product_id, stars, words_state) SELECT gen_random_uuid(), organization_id, id, $2, 5, 'none' FROM booking WHERE code = ANY($1)`, [[other.code, more[0].code], secondId])
  const beforeFewer = (await inList(walk))?.rating
  await set('ratings', { minRatings: 3 })
  const fewer = (await inList(walk))?.rating
  await set('ratings', { minRatings: 5 })
  delete had.ratings
  check(!beforeFewer && fewer?.average === 3.7 && fewer.count === 3 && !(await inList(walk))?.rating, `three needed instead of five: the one with three shows at once, and goes again at five (got ${JSON.stringify(beforeFewer)}, ${JSON.stringify(fewer)})`)
  // The migration leaves what guests see as it was: in where it shows, not where too few have rated
  const backfill = readFileSync(new URL('../supabase/migrations/0176_ratings_shown_and_order_changes.sql', import.meta.url), 'utf8').split('--> statement-breakpoint').at(-1)
  await db.query('BEGIN')
  await db.query(`UPDATE trip_rating SET shown_stars = NULL`)
  await db.query(backfill)
  const filled = (await db.query(`SELECT product_id = $1 AS main, count(*)::int AS n, count(*) FILTER (WHERE shown_stars = stars)::int AS shown FROM trip_rating WHERE product_id IN ($1, $2) GROUP BY 1 ORDER BY 1 DESC`, [productId, secondId])).rows.map(x => `${x.shown} of ${x.n}`).join()
  await db.query('ROLLBACK')
  check(filled === '5 of 5,0 of 3', `the migration keeps today's figures, and starts none (got ${filled})`)

  console.log('== the host reads the words')
  let rows = (await host()).ratings.filter(x => codes.includes(x.code))
  const lovely = rows.find(x => x.code === first.code)
  const named = rows.find(x => x.code === other.code)
  check(lovely.wordsState === 'waiting' && named.namesGuest === true && lovely.namesGuest === false, 'both wait, and the one with the guest\'s name says so')
  check((await answer(lovely.id, { action: 'private', wordsAt: lovely.wordsAt })).status === 400, 'keeping words off the page needs a reason: 400')
  check((await answer(lovely.id, { action: 'show', wordsAt: lovely.wordsAt })).status === 200 && (await answer(named.id, { action: 'private', wordsAt: named.wordsAt, reason: 'names_someone' })).status === 200, 'one shown, one kept off')
  html = await page()
  a = await api()
  check(a.rating.words.join() === 'Lovely, the captain waited' && a.rating.count === 5 && html.includes('Lovely, the captain waited') && !html.includes('boat was wet'), `only the words shown are on the page, and both ratings count (got ${JSON.stringify(a.rating)})`)
  check(![...codes, NAME, PHONE].some(x => html.includes(x) || JSON.stringify(a).includes(x)), 'no booking, name or number on the page or in its API')
  check(!ld.includes('captain waited'), 'the structured data has no words')
  r = await rate(first, 5, 'Lovely, the captain waited an hour')
  check(r.json?.stops?.[0]?.wordsState === 'waiting' && !(await page()).includes('captain waited'), 'changed words wait again, off the page')
  check((await answer(lovely.id, { action: 'show', wordsAt: lovely.wordsAt })).status === 409 && !(await page()).includes('captain waited'), 'an answer for the old words is refused: 409')

  console.log('== leaving a rating out')
  const low = rows.find(x => x.stars === 4)
  check((await answer(low.id, { action: 'leave_out', reason: 'A test booking of ours' })).status === 403, 'without two-step sign-in: 403')
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = $1`, [adminEmail])
  check((await answer(low.id, { action: 'leave_out', reason: 'Bad' })).status === 400, 'without saying why: 400')
  check((await answer(low.id, { action: 'leave_out', reason: 'A test booking of ours' })).status === 200 && (await api()).rating === null, 'left out: four count, so the page shows none')
  check(!('rating' in await inList(SLUG)) && !(await partnerHtml()).includes('out of 5'), 'nor the list or the partner\'s page, at once')
  check((await answer(low.id, { action: 'count' })).status === 200 && (await api()).rating?.count === 5, 'counted again: five')

  console.log('== forgetting the guest')
  await db.query(`UPDATE booking SET status = 'completed' WHERE code = ANY($1) AND status <> 'cancelled'`, [codes])
  r = await admin('POST', '/api/admin/guests/export', { q: PHONE })
  check(r.status === 200 && r.text.includes('boat was wet'), `their copy has what they said (got ${r.status})`)
  const found = (await admin('POST', '/api/admin/guests/find', { q: PHONE })).json
  r = await admin('POST', '/api/admin/guests/forget', { q: PHONE, expect: { bookings: found?.bookings?.length ?? 0, signups: 0 } })
  const after = await one(`SELECT count(*)::int AS n, count(words)::int AS words FROM trip_rating WHERE product_id = $1`, [productId])
  check(r.status === 200 && after.n === 5 && after.words === 0, `forgotten: the words are gone, the five stars stay (got ${r.status} ${r.text.slice(0, 120)}, ${JSON.stringify(after)})`)
  a = await api()
  check(a.rating?.count === 5 && a.rating.words.length === 0, 'and off the page')
  r = await rate(first, 1, 'Back again')
  check((await see(first)).json?.open === false && r.status === 409 && (await one(`SELECT count(words)::int AS n FROM trip_rating WHERE product_id = $1`, [productId])).n === 0, `their old link takes nothing new (got ${r.status})`)
  const audit = (await db.query(`SELECT action, details FROM audit_log WHERE target_id = ANY($1) AND action LIKE 'rating.%'`, [codes])).rows
  check(['rating.given', 'rating.words_shown', 'rating.words_private', 'rating.left_out', 'rating.counted_again'].every(x => audit.some(y => y.action === x)) && !audit.some(x => /captain|boat was wet|Ratingcheck/.test(x.details ?? '')), 'every step is audited, never a word')
  if (process.env.KEEP_RATINGS === '1') {
    const last = await went(1, 'paid', `+23320${String(Date.now()).slice(-7)}`)
    const given = await rate(last, 4, 'Kept for the gates: the boat was dry and on time')
    const row = (await host()).ratings.find(x => x.code === last.code)
    const shown = await answer(row.id, { action: 'show', wordsAt: row.wordsAt })
    check(given.status === 200 && shown.status === 200 && (await page()).includes('Kept for the gates'), 'kept for the gates: a booking to rate and a page with a rating and words')
    writeFileSync('.rating-pages', `/booking/${last.code}?token=${encodeURIComponent(last.token)} /experiences/${SLUG} /partners/${partnerSlug}`)
  }
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  // Again here, for a run that stopped between
  for (const [group, was] of Object.entries(had)) await set(group, was).catch(e => check(false, `${group} put back: ${e.message}`))
  await db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1`, [adminEmail, twoStepWas])
  const keep = process.env.KEEP_RATINGS === '1'
  if (codes.length && !keep) await db.query(`DELETE FROM booking WHERE code = ANY($1)`, [codes])
  if (secondId && !keep) await db.query(`DELETE FROM product WHERE id = $1`, [secondId])
  if (productId && !keep) await db.query(`DELETE FROM product WHERE id = $1`, [productId])
  if (partnerOrg && !keep) await db.query(`DELETE FROM organization WHERE id = $1`, [partnerOrg])
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} ratings check(s) failed`)
  process.exit(1)
}
console.log('\nAll ratings checks passed')
