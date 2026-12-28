#!/usr/bin/env node
/**
 * Test Lab access, end to end against a running server (#279, D64).
 *
 * Signed-out callers, ordinary users and testers are each refused what isn't
 * theirs; a sys-admin adds testers (new or existing accounts) and loads a
 * plan's tests from CSV; a tester sees only their own row, needs two-step
 * sign-in before saving MoMo details, can't change their own status, and is
 * stopped when paused. MoMo numbers never reach the audit log. The manual
 * gives a tester their pages and never a sys-admin one (#332, D92).
 *
 * Usage: node scripts/test-lab-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD (as in smoke.yml). Removes what it made.
 * Refuses to run when NODE_ENV=production.
 */
import { createHmac, randomUUID } from 'node:crypto'
import pg from 'pg'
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

const failures = []
const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) failures.push(label)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** RFC 6238 code (SHA-1, 30 s, 6 digits) from a base32 secret */
function totp(base32, at = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const ch of base32.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const h = createHmac('sha1', key).update(counter).digest()
  const o = h[h.length - 1] & 0xf
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0')
}

/** A person with a cookie jar; waits out a rate limit (D21) once */
function person() {
  const jar = new Map()
  async function call(method, path, body, retry = true) {
    const headers = { origin: H }
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    const form = body instanceof FormData
    if (body !== undefined && !form) headers['content-type'] = 'application/json'
    const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : form ? body : JSON.stringify(body), redirect: 'manual' })
    if (res.status === 429 && retry) {
      await sleep(11_000)
      return call(method, path, body, false)
    }
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';')
      const i = pair.indexOf('=')
      const v = pair.slice(i + 1)
      if (v) jar.set(pair.slice(0, i), v)
      else jar.delete(pair.slice(0, i))
    }
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* empty */ }
    return { status: res.status, text, json }
  }
  return { call }
}

const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const suffix = randomUUID().slice(0, 8)
const adminEmail = adminEmails.split(',')[0].trim()
const newEmail = `tl-new-${suffix}@example.com`
const testerEmail = `tl-tester-${suffix}@example.com`
const plainEmail = `tl-plain-${suffix}@example.com`
const password = `Tl-${suffix}-Passw0rd!`
const planName = `Senchi test plan: smoke ${suffix}`

try {
  console.log('== signed out')
  const anon = person()
  let r = await anon.call('GET', '/api/admin/lab/testers')
  check(r.status === 401, `admin testers → 401 (got ${r.status})`)
  r = await anon.call('GET', '/api/lab/me')
  check(r.status === 401, `lab/me → 401 (got ${r.status})`)
  r = await anon.call('GET', '/lab')
  check(r.status === 302, `/lab sends to sign-in (got ${r.status})`)

  const admin = person()
  r = await admin.call('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)

  console.log('== adding testers')
  r = await admin.call('POST', '/api/admin/lab/testers', { name: 'New Tester', email: newEmail })
  check(r.status === 201 && r.json?.existingAccount === false, `a new email gets an account and a tester row (got ${r.status} ${r.text.slice(0, 120)})`)
  const created = (await db.query('SELECT email_verified FROM "user" WHERE email = $1', [newEmail])).rows[0]
  check(created?.email_verified === true, 'the new account is ready for "Forgot password"')
  r = await admin.call('POST', '/api/admin/lab/testers', { name: 'New Tester', email: newEmail.toUpperCase() })
  check(r.status === 409, `the same email twice → 409 (got ${r.status})`)
  r = await admin.call('POST', '/api/admin/lab/testers', { name: 'Admin', email: adminEmail })
  check(r.status === 409, `a sys-admin can't be a tester (got ${r.status})`)
  for (const [email, name] of [[testerEmail, 'Smoke Tester'], [plainEmail, 'Plain User']]) {
    r = await admin.call('POST', '/api/auth/admin/create-user', { email, password, name })
    if (r.status !== 200) throw new Error(`create-user returned ${r.status}: ${r.text.slice(0, 200)}`)
    await db.query('UPDATE "user" SET email_verified = true WHERE email = $1', [email])
  }
  r = await admin.call('POST', '/api/admin/lab/testers', { name: 'Smoke Tester', email: testerEmail })
  check(r.status === 201 && r.json?.existingAccount === true, `an existing account is linked (got ${r.status})`)
  const testerId = r.json?.id
  r = await admin.call('GET', '/api/admin/lab/testers')
  check(r.status === 200 && r.json?.some(t => t.id === testerId), `the admin lists testers (got ${r.status})`)
  r = await admin.call('GET', '/api/admin/list/tester?limit=1')
  check(r.status === 404, `tester rows aren't in the generic admin list (got ${r.status})`)

  console.log('== an ordinary user')
  const plain = person()
  r = await plain.call('POST', '/api/auth/sign-in/email', { email: plainEmail, password })
  if (r.status !== 200) throw new Error(`plain sign-in returned ${r.status}`)
  r = await plain.call('GET', '/api/lab/me')
  check(r.status === 404, `lab/me → 404 (got ${r.status})`)
  r = await plain.call('GET', '/lab')
  check(r.status === 404, `/lab → 404 (got ${r.status})`)
  r = await plain.call('GET', '/api/admin/lab/testers')
  check(r.status === 403, `admin testers → 403 (got ${r.status})`)

  console.log('== the tester, before two-step sign-in')
  const me = person()
  r = await me.call('POST', '/api/auth/sign-in/email', { email: testerEmail, password })
  if (r.status !== 200) throw new Error(`tester sign-in returned ${r.status}`)
  r = await me.call('GET', '/api/lab/me')
  check(r.status === 200 && r.json?.twoFactor === false && !('momoNumber' in (r.json ?? {})), `lab/me answers, without MoMo details (got ${r.status})`)
  r = await me.call('GET', '/lab')
  check(r.status === 200, `/lab opens (got ${r.status})`)
  r = await me.call('PATCH', '/api/lab/me', { momoNumber: '0241234567' })
  check(r.status === 403 && /two-step/i.test(r.text), `saving needs two-step sign-in (got ${r.status})`)
  for (const [method, path] of [['GET', '/api/admin/lab/testers'], ['GET', '/api/admin/lab/plans'], ['GET', '/api/admin/lab/plan-files'], ['POST', '/api/admin/lab/plans/sync'], ['PATCH', `/api/admin/lab/testers/${testerId}`]]) {
    r = await me.call(method, path, method === 'GET' ? undefined : { status: 'active' })
    check(r.status === 403, `tester ${method} ${path} → 403 (got ${r.status})`)
  }

  console.log('== the tester, with two-step sign-in')
  r = await me.call('POST', '/api/auth/two-factor/enable', { password })
  const secret = new URL(r.json.totpURI).searchParams.get('secret')
  r = await me.call('POST', '/api/auth/two-factor/verify-totp', { code: totp(secret) })
  check(r.status === 200, `two-step sign-in turned on (got ${r.status})`)
  r = await me.call('PATCH', '/api/lab/me', { momoName: 'Smoke Tester', momoNumber: '+233 24 123 4567', momoNetwork: 'mtn', devices: [{ kind: 'tecno-infinix', model: 'Spark 20', os: 'Android 13', browsers: ['chrome', 'opera'] }] })
  check(r.status === 200, `devices and MoMo saved (got ${r.status} ${r.text.slice(0, 120)})`)
  r = await me.call('GET', '/api/lab/me')
  check(r.json?.momoNumber === '0241234567' && r.json?.devices?.[0]?.model === 'Spark 20', 'the number is stored as 0XXXXXXXXX')
  r = await me.call('PATCH', '/api/lab/me', { status: 'active', agreementSignedOn: '2026-12-06' })
  check(r.status === 400, `a tester can't set their own status or agreement (got ${r.status})`)
  r = await me.call('PATCH', '/api/lab/me', { momoNumber: '12345' })
  check(r.status === 400, `a wrong MoMo number → 400 (got ${r.status})`)

  console.log('== the manual and What\'s new: tester pages and notes, never sys-admin ones (#332, #333)')
  r = await me.call('GET', '/api/manual?for=%2Flab%2Freport%2F%5BassignmentId%5D%2F%5BcaseId%5D')
  const slugs = (r.json?.pages ?? []).map(p => p.slug)
  check(r.status === 200 && slugs.includes('lab-reporting') && slugs.includes('lab-pay'), `the tester's manual lists their pages (got ${r.status} ${slugs.join(',')})`)
  check(!slugs.some(s => ['payments-console', 'platform-switches', 'security', 'audit-log', 'test-lab', 'catalogue'].includes(s)), `no sys-admin or host pages listed (got ${slugs.join(',')})`)
  check(r.json?.match?.slug === 'lab-reporting' && r.json?.match?.anchor === 'sending-a-report', `? on a report opens Sending a report (got ${JSON.stringify(r.json?.match)})`)
  for (const s of ['payments-console', 'test-lab', 'security']) {
    r = await me.call('GET', `/api/manual/${s}`)
    check(r.status === 404, `tester reads ${s} → 404 (got ${r.status})`)
  }
  // Search reads every section's text, but only the tester's (#666)
  r = await me.call('GET', '/api/manual/search?q=how+do+I+add+a+screenshot+to+my+report')
  check(r.status === 200 && r.json.results.slice(0, 2).some(x => x.anchor === 'screenshots-and-recordings') && /screenshots/i.test(r.json.results[0]?.sentence ?? ''), `search finds Screenshots and recordings (got ${r.status} ${JSON.stringify(r.json?.results?.slice(0, 2))})`)
  r = await me.call('GET', '/api/manual/search?q=refund+payments+console+audit+log+platform+switches')
  check(r.status === 200 && !r.json.results.some(x => ['payments-console', 'platform-switches', 'security', 'audit-log', 'test-lab'].includes(x.slug)), `a tester's search never reaches a staff page (got ${(r.json?.results ?? []).map(x => x.slug).join(',')})`)
  r = await me.call('GET', '/api/manual/signing-in')
  check(r.status === 200 && !r.text.includes('platform-switches'), `signing in, without the link to a sys-admin page (got ${r.status})`)
  r = await me.call('GET', '/lab/help/lab-reporting')
  check(r.status === 200 && r.text.includes('Writing up a failure'), `/lab/help shows the page (got ${r.status})`)
  r = await plain.call('GET', '/lab/help')
  check(r.status === 404, `a non-tester gets 404 for /lab/help (got ${r.status})`)
  r = await plain.call('GET', '/api/manual/lab-reporting')
  check(r.status === 404, `a non-tester can't read tester pages (got ${r.status})`)
  r = await me.call('GET', '/api/whats-new')
  check(r.status === 200 && Array.isArray(r.json?.releases) && !r.text.includes('"Platform"') && r.json.releases.every(x => !x.intro), `What's new: no platform notes or intros for a tester (got ${r.status})`)
  r = await me.call('GET', '/lab/whats-new')
  check(r.status === 200 && r.text.includes('Changes to the app') && !r.text.includes('<ManualWhatsNewView'), `/lab/whats-new is drawn on the server (got ${r.status})`)
  r = await plain.call('GET', '/lab/whats-new')
  check(r.status === 404, `a non-tester gets 404 for /lab/whats-new (got ${r.status})`)

  console.log('== paused')
  r = await admin.call('PATCH', `/api/admin/lab/testers/${testerId}`, { status: 'paused', agreementSignedOn: '2026-12-06' })
  check(r.status === 200, `the admin pauses the tester (got ${r.status})`)
  r = await me.call('PATCH', '/api/lab/me', { momoName: 'Smoke' })
  check(r.status === 403, `a paused tester can't save (got ${r.status})`)
  r = await me.call('GET', '/api/lab/me')
  check(r.status === 200 && r.json?.status === 'paused', `lab/me says paused (got ${r.status})`)

  console.log('== the master test plan, from the deployed files (#484, D156)')
  r = await admin.call('POST', '/api/admin/lab/plans', { name: planName, csv: 'A,A1,Open the planner' })
  check(r.status === 404 || r.status === 405, `pasting a plan is gone (got ${r.status})`)
  r = await admin.call('POST', '/api/admin/lab/plans/sync')
  check(r.status === 200 && r.json?.plans >= 1 && r.json?.skipped?.length === 0, `the plans load from the files (got ${r.status} ${r.text.slice(0, 160)})`)
  r = await admin.call('GET', '/api/admin/lab/plan-files')
  const labArea = r.json?.areas?.find(a => a.area === 'test-lab')
  const labE1 = labArea?.sections?.find(x => x.letter === 'E')?.tests?.find(t => t.number === 'E1')
  check(r.status === 200 && labArea?.name === 'Senchi test plan: Test Lab' && labArea.errors.length === 0, `the whole plan reads from the files (got ${r.status} ${labArea?.name})`)
  check(/\/lab/.test(labE1?.stepsHtml ?? '') && /sign-in page/.test(labE1?.expectedHtml ?? ''), `a test has its steps and expected result (got ${JSON.stringify(labE1)?.slice(0, 160)})`)
  r = await admin.call('GET', '/api/admin/lab/plans')
  const labPlan = r.json?.find(p => p.name === 'Senchi test plan: Test Lab')
  check(labPlan?.area === 'test-lab' && labPlan.tests === labArea.tests, `the loaded plan matches its file (got ${labPlan?.tests} of ${labArea?.tests})`)
  // Half a plan (a file that drops numbers the Test Lab has) is skipped, never loaded over the rest (D159)
  await db.query(`INSERT INTO test_case (id, plan_id, section, number, title, minutes, access, sort_order) VALUES (gen_random_uuid(), $1, 'J', 'J99', 'Only in the database', 2, 'guest', 999)`, [labPlan.id])
  r = await admin.call('POST', '/api/admin/lab/plans/sync')
  const live = (await db.query('SELECT count(*)::int AS n FROM test_case WHERE plan_id = $1 AND retired_at IS NULL', [labPlan.id])).rows[0].n
  check(r.json?.skipped?.some(x => x.startsWith('test-lab.md: lacks J99')) && live === labArea.tests + 1, `a file missing a known number is skipped and retires nothing (got ${JSON.stringify(r.json?.skipped)} ${live})`)
  await db.query(`DELETE FROM test_case WHERE plan_id = $1 AND number = 'J99'`, [labPlan.id])
  // A plan made here for the rounds below; the file plans are Josh's
  const plan = (await db.query('INSERT INTO test_plan (id, name) VALUES (gen_random_uuid(), $1) RETURNING id', [planName])).rows[0]
  await db.query(`INSERT INTO test_case (id, plan_id, section, number, title, minutes, access, sort_order) VALUES
    (gen_random_uuid(), $1, 'A', 'A1', 'Open the planner', 5, 'guest', 0), (gen_random_uuid(), $1, 'A', 'A2', 'Keep, then skip', 8, 'guest', 1), (gen_random_uuid(), $1, 'B', 'B1', 'Edit a product', 10, 'backoffice', 2)`, [plan.id])

  console.log('== rounds and reports (#280)')
  r = await admin.call('PATCH', `/api/admin/lab/testers/${testerId}`, { status: 'active' })
  const planId = plan.id
  const due = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
  const roundId = (await db.query(`INSERT INTO test_round (id, name, kind, due_on, status) VALUES (gen_random_uuid(), $1, 'full', $2, 'open') RETURNING id`, [`Smoke round ${suffix}`, due])).rows[0].id
  const assignmentId = (await db.query(`INSERT INTO test_assignment (id, round_id, tester_id, plan_id, section, cell) VALUES (gen_random_uuid(), $1, $2, $3, 'A', 'tecno-chrome-slow') RETURNING id`, [roundId, testerId, planId])).rows[0].id
  r = await me.call('GET', '/api/lab/rounds')
  const mine = r.json?.find(x => x.id === roundId)
  check(r.status === 200 && mine?.assignments?.[0]?.cases?.length === 2, `the tester sees the round with section A's 2 tests (got ${r.status} ${JSON.stringify(mine?.assignments?.[0]?.cases?.map(c => c.number))})`)
  const caseA1 = mine?.assignments[0].cases.find(c => c.number === 'A1')?.id
  const fileRound = (await db.query(`INSERT INTO test_round (id, name, kind, due_on, status) VALUES (gen_random_uuid(), $1, 'full', $2, 'open') RETURNING id`, [`Smoke round ${suffix} plan`, due])).rows[0].id
  await db.query(`INSERT INTO test_assignment (id, round_id, tester_id, plan_id, section, cell) VALUES (gen_random_uuid(), $1, $2, $3, 'E', 'tecno-chrome-slow')`, [fileRound, testerId, labPlan.id])
  r = await me.call('GET', '/api/lab/rounds')
  const fromFile = r.json?.find(x => x.id === fileRound)?.assignments?.[0]
  check(fromFile?.cases?.map(c => c.number).join(',') === 'E1' && /sign-in page/.test(fromFile.cases[0].expectedHtml) && /\/lab/.test(fromFile.cases[0].stepsHtml), `the tester sees the steps and expected result of their test (got ${JSON.stringify(fromFile?.cases)?.slice(0, 200)})`)
  check(fromFile?.sectionName === "Who can't get in" && /sys-admin account/.test(fromFile?.setupHtml ?? ''), `and the section's name and the plan's test data (got ${fromFile?.sectionName})`)
  await db.query('DELETE FROM test_round WHERE id = $1', [fileRound])
  r = await plain.call('GET', '/api/lab/rounds')
  check(r.status === 404, `a non-tester gets no rounds (got ${r.status})`)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  const shot = (bytes, type) => { const f = new FormData(); f.append('file', new Blob([bytes], { type }), 'shot.png'); return f }
  // Screenshots never sent with a report go after their days (2 by default, #664): an upload clears them
  const oldShots = (await db.query(`INSERT INTO test_evidence (id, tester_id, mime, bytes, size, created_at) SELECT gen_random_uuid(), $1, 'image/png', $2, $3, now() - d * interval '1 day' FROM unnest(array[3, 1]) AS d RETURNING id, created_at`, [testerId, png, png.length])).rows.sort((a, b) => a.created_at - b.created_at).map(x => x.id)
  r = await me.call('POST', '/api/lab/evidence', shot(png, 'image/png'))
  const shotsLeft = (await db.query('SELECT id FROM test_evidence WHERE id = ANY($1)', [oldShots])).rows.map(x => x.id)
  check(shotsLeft.join() === oldShots[1], `an unused screenshot 3 days old is cleared, one a day old kept (${shotsLeft.length} left)`)
  await db.query('DELETE FROM test_evidence WHERE id = ANY($1)', [oldShots])
  check(r.status === 201 && !!r.json?.id, `a screenshot uploads (got ${r.status} ${r.text.slice(0, 100)})`)
  const shotId = r.json?.id
  r = await me.call('POST', '/api/lab/evidence', shot(Buffer.from('<svg/>'), 'image/svg+xml'))
  check(r.status === 415, `an SVG is refused (got ${r.status})`)
  r = await me.call('POST', '/api/lab/evidence', shot(Buffer.alloc(800 * 1024, 1), 'image/png'))
  check(r.status === 413, `800 KB is refused (got ${r.status})`)
  r = await me.call('GET', `/api/lab/evidence/${shotId}`)
  check(r.status === 200, `the tester sees their screenshot (got ${r.status})`)
  r = await plain.call('GET', `/api/lab/evidence/${shotId}`)
  check(r.status === 404, `someone else gets 404 for it (got ${r.status})`)
  r = await anon.call('GET', `/api/lab/evidence/${shotId}`)
  check(r.status === 401, `signed out gets 401 for it (got ${r.status})`)
  r = await admin.call('GET', `/api/lab/evidence/${shotId}`)
  check(r.status === 200, `a sys-admin sees it (got ${r.status})`)
  const report = { assignmentId, caseId: caseA1, result: 'fail', deviceKind: 'tecno-infinix', deviceModel: 'Spark 20', os: 'Android 13', browser: 'chrome', network: 'patchy', downMbps: 1.4, town: 'Kasoa', build: '0.1.0 abcdef1', steps: '1. Opened the planner 2. Tapped keep 3. Nothing happened', minutes: 7, evidence: [shotId] }
  r = await me.call('POST', '/api/lab/reports', { ...report, network: 'wifi' })
  check(r.status === 400 && /This assignment is for/.test(r.text), `the wrong network is refused (got ${r.status})`)
  r = await me.call('POST', '/api/lab/reports', { ...report, steps: '' })
  check(r.status === 400, `a fail needs steps (got ${r.status})`)
  r = await plain.call('POST', '/api/lab/reports', report)
  check(r.status === 404, `a non-tester can't report (got ${r.status})`)
  r = await me.call('POST', '/api/lab/reports', report)
  check(r.status === 201 && !!r.json?.id, `a fail with a screenshot is sent (got ${r.status} ${r.text.slice(0, 120)})`)
  const reportId = r.json?.id
  const attached = (await db.query('SELECT report_id FROM test_evidence WHERE id = $1', [shotId])).rows[0]?.report_id
  check(attached === reportId, 'the screenshot is attached to the report')
  r = await me.call('POST', '/api/lab/reports', { ...report, minutes: 9, evidence: [] })
  report.evidence = []
  check(r.status === 200, `changing a pending report keeps one report (got ${r.status})`)
  const left = (await db.query('SELECT count(*)::int AS n FROM test_evidence WHERE id = $1', [shotId])).rows[0].n
  check(left === 0, 'a screenshot dropped from the report is deleted')
  r = await me.call('GET', `/api/lab/reports/${reportId}`)
  check(r.status === 200 && r.json?.minutes === 9 && r.json?.reviewStatus === 'pending', `the tester reads their report (got ${r.status})`)
  r = await plain.call('GET', `/api/lab/reports/${reportId}`)
  check(r.status === 404, `someone else can't (got ${r.status})`)
  r = await me.call('GET', '/lab/report/' + assignmentId + '/' + caseA1)
  check(r.status === 200, `the report page opens (got ${r.status})`)
  r = await me.call('GET', '/api/lab/pay')
  check(r.status === 200 && r.json?.pay === null, `pay is empty before any review (got ${r.status})`)
  await db.query(`UPDATE test_round SET status = 'closed' WHERE id = $1`, [roundId])
  r = await me.call('POST', '/api/lab/reports', report)
  check(r.status === 409, `a closed round takes no reports (got ${r.status})`)
  await db.query(`UPDATE test_round SET status = 'open' WHERE id = $1`, [roundId])

  console.log('== review (#281)')
  r = await me.call('GET', '/api/admin/lab/reports')
  check(r.status === 403, `a tester can't see the review queue (got ${r.status})`)
  r = await anon.call('GET', '/api/admin/lab/reports')
  check(r.status === 401, `signed out can't (got ${r.status})`)
  r = await admin.call('GET', '/api/admin/lab/reports?status=pending')
  const queued = r.json?.find(x => x.id === reportId)
  check(r.status === 200 && queued?.maxVerified === 8 && queued?.testerName === 'Smoke Tester', `the queue shows the report, verified minutes capped at 8 (got ${r.status} ${queued?.maxVerified})`)
  r = await me.call('POST', `/api/admin/lab/reports/${reportId}/review`, { decision: 'accept' })
  check(r.status === 403, `a tester can't review (got ${r.status})`)
  r = await admin.call('POST', `/api/admin/lab/reports/${reportId}/review`, { decision: 'reject', reason: 'no' })
  check(r.status === 400, `a reject needs a reason of 5 letters or more (got ${r.status})`)
  r = await admin.call('POST', `/api/admin/lab/reports/${reportId}/review`, { decision: 'reject', reason: 'Which step? Add the screen you saw.' })
  check(r.status === 200, `reject with a reason (got ${r.status})`)
  r = await admin.call('POST', `/api/admin/lab/reports/${reportId}/review`, { decision: 'accept' })
  check(r.status === 409, `a reviewed report can't be reviewed again (got ${r.status})`)
  r = await me.call('GET', `/api/lab/reports/${reportId}`)
  check(r.json?.reviewStatus === 'rejected' && /Which step/.test(r.json?.reviewReason ?? ''), 'the tester sees the rejection and why')
  r = await me.call('POST', '/api/lab/reports', report)
  check(r.status === 200, `the tester sends it again (got ${r.status})`)
  if (!process.env.NUXT_GITHUB_ISSUES_TOKEN) {
    r = await admin.call('POST', `/api/admin/lab/reports/${reportId}/review`, { decision: 'accept', issue: 'new' })
    check(r.status === 503 && /#283/.test(r.text), `without a GitHub token a new issue is refused and nothing saved (got ${r.status})`)
  }
  r = await admin.call('POST', `/api/admin/lab/reports/${reportId}/review`, { decision: 'accept', issue: 'duplicate' })
  check(r.status === 400, `a repeat needs the open issue's number (got ${r.status})`)
  r = await admin.call('POST', `/api/admin/lab/reports/${reportId}/review`, { decision: 'accept', verifiedMinutes: 60, issue: 'duplicate', duplicateOf: 292 })
  check(r.status === 200 && r.json?.verifiedMinutes === 7 && r.json?.issueNumber === 292, `accepted as a repeat of #292, verified minutes held to what was logged (got ${r.status} ${r.text.slice(0, 120)})`)
  r = await me.call('POST', '/api/lab/reports', report)
  check(r.status === 409, `an accepted report is locked (got ${r.status})`)
  r = await me.call('GET', '/api/lab/pay')
  check(r.json?.pay?.verifiedMinutes === 7 && r.json?.pay?.basePesewas === 408 && r.json?.pay?.bonusPesewas === 0, `the tester's pay: 7 minutes, GH₵4.08, no bonus for a repeat (got ${JSON.stringify(r.json?.pay)})`)

  console.log('== rounds, coverage and pay (#282)')
  for (const [m, path, body] of [['GET', '/api/admin/lab/rounds'], ['POST', '/api/admin/lab/rounds', { name: 'x', kind: 'full', dueOn: due }], ['GET', '/api/admin/lab/settings'], ['GET', '/api/admin/lab/pay'], ['GET', '/api/admin/lab/pay?format=csv'], ['GET', '/api/admin/lab/plan-files'], ['POST', '/api/admin/lab/plans/sync']]) {
    r = await me.call(m, path, body)
    check(r.status === 403, `tester ${m} ${path} → 403 (got ${r.status})`)
    r = await anon.call(m, path, body)
    check(r.status === 401, `signed out ${m} ${path} → 401 (got ${r.status})`)
  }
  r = await admin.call('POST', '/api/admin/lab/rounds', { name: `Smoke round ${suffix} two`, kind: 'regression', source: 'PR #1', dueOn: due })
  check(r.status === 201, `a round is made (got ${r.status})`)
  const round2 = r.json?.id
  r = await admin.call('GET', '/api/admin/lab/rounds')
  const listed = r.json?.find?.(x => x.id === roundId)
  check(r.status === 200 && listed?.assignments === 1 && listed?.accepted === 1 && listed?.pending === 0, `the rounds list counts each round's own assignments and reports (got ${r.status} ${JSON.stringify(listed)})`)
  r = await admin.call('POST', `/api/admin/lab/rounds/${round2}/assignments`, { testerId, planId, cell: 'iphone-safari-4g', sections: ['A'] })
  check(r.status === 400 && /no iPhone/.test(r.text), `a tester can't get a phone they haven't listed (got ${r.status} ${r.text.slice(0, 80)})`)
  r = await admin.call('POST', `/api/admin/lab/rounds/${round2}/assignments`, { testerId, planId, cell: 'laptop-wifi', sections: ['A'] })
  check(r.status === 400, `a section with no laptop tests can't go on the laptop (got ${r.status})`)
  r = await admin.call('POST', `/api/admin/lab/rounds/${round2}/assignments`, { testerId, planId, cell: 'android-opera-4g', sections: ['A'] })
  check(r.status === 201 && r.json?.made === 1, `assigned A on Android Opera 4G (got ${r.status} ${r.text.slice(0, 80)})`)
  r = await admin.call('POST', `/api/admin/lab/rounds/${round2}/assignments`, { testerId, planId, cell: 'android-opera-4g', sections: ['A'] })
  check(r.json?.made === 0 && r.json?.skipped === 1, 'assigning it again changes nothing')
  r = await admin.call('GET', `/api/admin/lab/rounds/${roundId}`)
  const grid = r.json?.coverage?.[0]?.sections?.find(s => s.section === 'A')?.cells
  check(r.status === 200 && grid?.['tecno-chrome-slow']?.accepted === 1 && grid?.['tecno-chrome-slow']?.needed === 2 && grid?.['iphone-safari-4g']?.assigned === false && grid?.['laptop-wifi'] === null,
    `coverage: A on Tecno 1 of 2 accepted, iPhone not assigned, no laptop tests (got ${JSON.stringify(grid)})`)
  check(r.json?.load?.[0]?.minutes === 13 && r.json?.load?.[0]?.limitMinutes === 480, `load: 13 of 480 minutes (A1 5 + A2 8) (got ${JSON.stringify(r.json?.load)})`)
  r = await admin.call('GET', `/api/admin/lab/rounds/${round2}`)
  const second = r.json?.assignments?.[0]?.id
  r = await admin.call('DELETE', `/api/admin/lab/assignments/${second}`)
  check(r.status === 200, `an assignment with no reports can be taken back (got ${r.status})`)
  r = await admin.call('DELETE', `/api/admin/lab/assignments/${assignmentId}`)
  check(r.status === 409, `one with reports stays (got ${r.status})`)
  r = await admin.call('PATCH', `/api/admin/lab/rounds/${round2}`, { status: 'closed' })
  check(r.status === 200, `close a round (got ${r.status})`)
  r = await admin.call('POST', `/api/admin/lab/rounds/${round2}/assignments`, { testerId, planId, cell: 'android-opera-4g', sections: ['A'] })
  check(r.status === 409, `a closed round takes no assignments (got ${r.status})`)
  r = await admin.call('GET', '/api/admin/lab/settings')
  check(r.json?.pay?.ratePesewas === 3500 && r.json?.pay?.monthlyCapPesewas === 250000, 'pay settings start at Finance\'s estimates')
  r = await admin.call('PUT', '/api/admin/lab/settings', { ...r.json.pay, ratePesewas: 50 })
  check(r.status === 400, `a rate under GH₵1 is refused (got ${r.status})`)
  r = await admin.call('GET', '/api/admin/lab/pay')
  const line = r.json?.lines?.find(l => l.testerId === testerId)
  check(line?.totalPesewas === 408 && line?.momoNumber === '0241234567', `the payout list: GH₵4.08 to 0241234567 (got ${JSON.stringify(line)})`)
  r = await admin.call('GET', '/api/admin/lab/pay?format=csv')
  check(r.status === 200 && r.text.startsWith('Month,Tester,MoMo name') && r.text.includes(',0241234567,mtn,7,0,4.08,0.00,4.08'), `the CSV has the line (got ${r.status} ${r.text.slice(0, 160)})`)

  console.log('== nothing personal in the audit log')
  const leaked = (await db.query(`SELECT count(*)::int AS n FROM audit_log WHERE details LIKE '%241234567%' OR details LIKE '%@example.com%'`)).rows[0].n
  check(leaked === 0, `no MoMo numbers or emails in audit details (found ${leaked})`)
} finally {
  await db.query('DELETE FROM test_round WHERE name LIKE $1', [`Smoke round ${suffix}%`]).catch(() => {})
  await db.query('DELETE FROM test_plan WHERE name = $1', [planName]).catch(() => {})
  for (const email of [newEmail, testerEmail, plainEmail]) {
    await db.query('DELETE FROM session WHERE user_id IN (SELECT id FROM "user" WHERE email = $1)', [email]).catch(() => {})
    await db.query('DELETE FROM "user" WHERE email = $1', [email]).catch(() => {})
  }
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} Test Lab check(s) failed`)
  process.exit(1)
}
console.log('\nAll Test Lab checks passed')
