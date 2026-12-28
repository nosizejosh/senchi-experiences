#!/usr/bin/env node
/**
 * Businesses that sign themselves up (#68, D291). Starts its own copy of the
 * built server with NUXT_TENANT_SIGNUP_ENABLED=true, on the same database, and:
 *
 * - the main server (switch off) still answers sign-up and address checks as invitation-only;
 * - a business signs up with a proper address, and is no host: every host route is 404;
 * - it can't invite people, take a kept-back address later, or keep more than 10 files;
 * - its pages draw at phone and laptop width with no axe problems (SHOTS=<folder> keeps pictures);
 * - its application can't be sent unfinished, by a member, or twice; a
 *   licence from another organisation's Files is refused;
 * - 82Brands decides with two-step sign-in and every check ticked: back for a
 *   change, approved (a host from then on) or declined; nothing goes round it;
 * - a partner's own request to host waits for review with the switch on too;
 * - an applicant's details are removed on request (#729, D330): files, business
 *   and accounts; never a host, 82Brands, one waiting or one with records;
 * - no contact details in the audit log.
 *
 * Usage: node scripts/host-signup-check.mjs http://localhost:3000
 * Needs a production build, NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and
 * NUXT_SUPER_ADMIN_INITIAL_PASSWORD, Chrome (CHROME_PATH) and the catalogue seeds. SERVER_LOG adds
 * its server's log to a file. Removes what it made. Refuses NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { checker, person as call } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { signupServer } from './lib/signup-server.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const MAIN = process.argv[2] ?? 'http://localhost:3000'
requireFreshBuild(MAIN)
const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
if (!url || !adminEmails || !adminPassword) {
  console.error('NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD must be set')
  process.exit(2)
}
const { check, failures } = checker()
const server = await signupServer({ main: MAIN, port: process.env.SIGNUP_CHECK_PORT ?? '3018' })
const { person } = server

const db = new pg.Client({ connectionString: url })
await db.connect()
await readTheLog(db)
const q = (text, values) => db.query(text, values).then(r => r.rows)
const one = (text, values) => q(text, values).then(r => r[0])
const suffix = randomUUID().slice(0, 6)
const slug = k => `test-signup-${k}-${suffix}`
const email = k => `signup-${k}-${suffix}@example.com`
const password = `Su-${suffix}-Passw0rd!`
const PHONE = '+233 24 000 0068'
const CONTACT = `Signup Contact ${suffix}`
let adminId = null
let hadTwoFactor = null
let fileId = null
let ip = 0
const full = { kind: 'host', businessType: 'registered', registrationNumber: 'BN123456', about: 'Guided walks to the hills above the river for groups of up to eight, with lunch.', area: 'Atimpoku, Eastern Region', contactName: CONTACT, contactPhone: PHONE, licence: 'applied', licenceFileId: null }
const signUp = (who, k, s = slug(k)) => who('POST', '/api/auth/sign-up/email', { name: `Signup ${k} person`, email: email(k), password, companyName: `Signup check ${k} ${suffix}`, companySlug: s }, `10.90.0.${++ip}`)
const signIn = (who, k) => who('POST', '/api/auth/sign-in/email', { email: email(k), password }, `10.91.0.${++ip}`)
const orgOf = k => one(`SELECT * FROM organization WHERE slug = $1`, [slug(k)])
const appOf = async k => one(`SELECT * FROM org_application WHERE organization_id = $1`, [(await orgOf(k)).id])
const checks = { identity: true, licence: true, agreement: true }

const look = (pages, k) => server.look(pages, { check, hide: suffix, ip: () => `10.92.0.${++ip}`, as: k ? { email: email(k), password } : null })

try {
  await server.up()
  const admin = person()
  const adminEmail = adminEmails.split(',')[0].trim()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}: ${r.text.slice(0, 200)}`)
  ;({ id: adminId, two_factor_enabled: hadTwoFactor } = await one(`SELECT id, two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail]))
  await q(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])

  console.log('== the switch: off on the main server, on here')
  const off = call(MAIN)
  check((await off('GET', `/api/org/check-slug?slug=${slug('a')}`)).status === 404, 'switch off: a stranger can\'t ask which addresses are free (404)')
  const anon = person()
  const free = async s => (await anon('GET', `/api/org/check-slug?slug=${s}`)).json?.isAvailable
  check(await free(slug('a')) === true && await free('senchi') === false && await free('signup') === false && await free('honeymoon') === false && await free('82brands') === false, 'a free address is offered; a host\'s, a page\'s, an occasion\'s and 82Brands\' are not')

  console.log('== a business signs up, and is no host')
  for (const s of ['system', 'honeymoon', 'Not A Slug']) {
    r = await signUp(person(), 'bad', s)
    check(r.status === 400 && !(await one(`SELECT 1 FROM "user" WHERE email = $1`, [email('bad')])), `the address "${s}" is refused before an account is made (got ${r.status})`)
  }
  for (const [body, why] of [[{ name: '<a href=//evil.example>Win</a>' }, 'markup in a person\'s name'], [{ name: 'Win at www.evil.example' }, 'a link in it'], [{ companyName: '82 Brands Ltd' }, '82Brands\' name']]) {
    r = await person()('POST', '/api/auth/sign-up/email', { name: 'Bad person', email: email('bad'), password, companyName: 'Fine name', companySlug: slug('bad'), ...body }, `10.90.1.${++ip}`)
    check(r.status === 400 && !(await one(`SELECT 1 FROM "user" WHERE email = $1`, [email('bad')])), `${why} is refused, so no email carries it (got ${r.status})`)
  }
  const owner = person()
  r = await signUp(owner, 'a')
  let org = await orgOf('a')
  check(r.status === 200 && org && !org.is_host && !org.is_partner && org.joined_as === 'host' && org.joined_via === 'self_signup' && !org.host_since, `signed up: an organisation that is nothing yet (${r.status} host ${org?.is_host})`)
  check((await appOf('a'))?.status === 'draft', 'with an application to fill in')
  await q(`UPDATE "user" SET email_verified = true WHERE email = $1`, [email('a')])
  check((await signIn(owner, 'a')).status === 200, 'its owner signs in')
  r = await owner('GET', `/api/org/profile?slug=${slug('a')}`)
  check(r.json?.isHost === false && r.json.application?.status === 'draft' && r.json.myRole === 'owner', `the menu knows: applying, no host (${r.text.slice(0, 200)})`)
  const codes = []
  for (const [m, path, b] of [['GET', 'products'], ['POST', 'products', { partnershipId: null, name: 'Too soon', slug: 'too-soon', kind: 'experience', priceBasis: 'per_person' }], ['GET', 'bookings'], ['GET', 'partners'], ['GET', 'payouts'], ['GET', 'guests']]) codes.push((await owner(m, `/api/host/${slug('a')}/${path}`, b)).status)
  check(codes.every(c => c === 404), `every host route is 404 (${codes.join(' ')})`)
  r = await owner('POST', '/api/auth/organization/create', { name: 'A second one', slug: slug('second') })
  check(r.status === 403 && !(await orgOf('second')), `one application at a time (got ${r.status})`)

  await owner('POST', '/api/auth/organization/set-active', { organizationId: org.id })
  codes.length = 0
  for (const [path, b] of [['/api/org/invite', { email: email('friend') }], ['/api/auth/organization/invite-member', { email: email('friend'), role: 'admin', organizationId: org.id }]]) codes.push((await owner('POST', path, b)).status)
  check(codes.every(c => c === 403) && !(await one(`SELECT 1 FROM invitation WHERE organization_id = $1`, [org.id])), `no invitations go out in a stranger's name (${codes.join(' ')})`)
  codes.length = 0
  for (const s of ['system', 'honeymoon', '82brands']) {
    codes.push((await owner('PATCH', '/api/org/update', { slug: s })).status)
    codes.push((await owner('POST', '/api/auth/organization/update', { organizationId: org.id, data: { slug: s } })).status)
  }
  check(codes.every(c => c === 400) && (await orgOf('a')).id === org.id, `nor can it take one of those addresses later (${codes.join(' ')})`)
  r = await owner('GET', '/api/manual')
  check(r.status === 200 && r.text.includes('signing-up-to-sell') && !r.text.includes('"payouts"'), 'it reads the applicants\' help and not the hosts\'')
  await q(`INSERT INTO file (id, original_name, file_name, mime_type, file_type, size, path, storage_provider, organization_id) SELECT gen_random_uuid(), 'x.pdf', 'signup-check-' || n, 'application/pdf', 'document', 1, 'x', 'local', $1 FROM generate_series(1, 10) n`, [org.id])
  check((await owner('POST', `/api/org/files?slug=${slug('a')}`, {})).status === 409, 'and keeps at most 10 files until it is approved (409)')
  await q(`DELETE FROM file WHERE organization_id = $1`, [org.id])

  console.log('== the pages, on a phone and a laptop: they draw, with nothing off the side and no axe problems')
  await look([['/signup', 'reads every application', 'signup']])
  await look([[`/admin/${slug('a')}`, 'Start your application', 'home'], [`/admin/${slug('a')}/apply`, 'What would you like to sell?', 'apply'], [`/admin/${slug('a')}/help/signing-up-to-sell`, 'What happens next', 'help']], 'a')

  console.log('== the application: unfinished, by a member, someone else\'s licence')
  r = await owner('POST', '/api/org/application/submit', { slug: slug('a'), declare: true })
  check(r.status === 422 && r.json?.data?.problems?.length === 6 && (await appOf('a')).status === 'draft', `unfinished: 422 with what's missing (${r.status}, ${r.json?.data?.problems?.length})`)
  r = await owner('PUT', '/api/org/application', { slug: slug('a'), ...full, about: null })
  check(r.status === 200 && r.json.problems.length === 1, `half of it saves (${r.status}, ${r.json?.problems?.length} left)`)
  const senchi = (await one(`SELECT id FROM organization WHERE slug = 'senchi'`)).id
  fileId = randomUUID()
  await q(`INSERT INTO file (id, original_name, file_name, mime_type, file_type, size, path, storage_provider, organization_id) VALUES ($1, 'senchi-licence.pdf', 'x.pdf', 'application/pdf', 'document', 1, 'x', 'local', $2)`, [fileId, senchi])
  r = await owner('PUT', '/api/org/application', { slug: slug('a'), ...full, licence: 'have', licenceFileId: fileId })
  check(r.status === 400 && !(await appOf('a')).licence_file_id, `another organisation's file is refused (got ${r.status})`)
  r = await owner('PUT', '/api/org/application', { slug: slug('a'), ...full, status: 'approved', isHost: true })
  check(r.status === 200 && (await appOf('a')).status === 'draft', 'a status in the request is ignored')
  const member = person()
  await signUp(member, 'm')
  await q(`UPDATE "user" SET email_verified = true WHERE email = $1`, [email('m')])
  await signIn(member, 'm')
  const memberId = (await one(`SELECT id FROM "user" WHERE email = $1`, [email('m')])).id
  check((await member('GET', `/api/org/application?slug=${slug('a')}`)).status === 403, 'another business can\'t read it (403)')
  await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'member', now())`, [randomUUID(), org.id, memberId])
  r = await member('GET', `/api/org/application?slug=${slug('a')}`)
  check(r.status === 200 && r.json.canEdit === false, 'a member reads it')
  check((await member('PUT', '/api/org/application', { slug: slug('a'), ...full })).status === 403 && (await member('POST', '/api/org/application/submit', { slug: slug('a'), declare: true })).status === 403, 'and can\'t change or send it (403)')
  check((await admin('PUT', '/api/org/application', { slug: slug('a'), ...full })).status === 403, 'nor can a sys-admin for them (403)')
  check((await owner('POST', '/api/org/application/submit', { slug: slug('a') })).status === 400, 'sending needs the declaration (400)')
  r = await owner('POST', '/api/org/application/submit', { slug: slug('a'), declare: true })
  check(r.status === 200 && (await appOf('a')).status === 'submitted', `sent (${r.status})`)
  check((await q(`SELECT 1 FROM audit_log WHERE target_id = $1 AND action = 'application.platform_told' AND details::text !~ 'no_address|not_configured'`, [org.id])).length === 1, '82Brands is told once, by email (the sys-admin\'s own address is sent to, so without a mail key here it is tried and refused)')
  check((await owner('POST', '/api/org/application/submit', { slug: slug('a'), declare: true })).status === 409 && (await owner('PUT', '/api/org/application', { slug: slug('a'), ...full })).status === 409, 'sent once, and fixed while 82Brands reads it (409)')

  console.log('== 82Brands decides')
  // Each decision names when the application it read was sent, as the page does
  const decide = async (who, b, k = 'a') => who('POST', `/api/admin/organizations/${(await orgOf(k)).id}/application`, { readAt: (await appOf(k)).submitted_at?.toISOString() ?? null, ...b })
  check((await owner('GET', '/api/admin/organizations/applications')).status === 403 && (await decide(owner, { action: 'approve', checks })).status === 403 && (await decide(person(), { action: 'approve', checks })).status === 401, 'only a sys-admin: the owner is 403, signed out 401')
  r = await decide(admin, { action: 'approve', checks })
  check(r.status === 403 && /Two-step/.test(r.text), `and only with two-step sign-in (got ${r.status})`)
  await q(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  r = await admin('GET', '/api/admin/organizations/applications')
  const mine = r.json?.applications?.find(a => a.slug === slug('a'))
  check(mine?.contactPhone === PHONE && mine.about === full.about && r.json.applications[0].status === 'submitted', 'the review shows what they wrote and who to ring, the waiting ones first')
  check((await decide(admin, { action: 'approve', checks: { ...checks, agreement: false } })).status === 400 && (await decide(admin, { action: 'decline', note: 'no' })).status === 400, 'approving needs every check, declining needs a reason (400)')
  r = await admin('POST', `/api/admin/organizations/${org.id}/kinds`, { action: 'set', isHost: true })
  check(r.status === 409 && !(await orgOf('a')).is_host, `Make host can't go round it (409, got ${r.status})`)
  r = await decide(admin, { action: 'changes', note: 'Please send your tourism licence once you have it.' })
  check(r.status === 200 && (await appOf('a')).status === 'changes', `sent back (${r.status})`)
  r = await owner('GET', `/api/org/application?slug=${slug('a')}`)
  check(r.json?.decisionNote?.startsWith('Please send your tourism licence') && r.json.canEdit === true, 'the owner reads the note and can change it')
  const firstSent = (await appOf('a')).submitted_at.toISOString()
  check((await decide(admin, { action: 'approve', checks })).status === 409, 'one sent back can\'t be approved until it comes again (409)')
  await owner('PUT', '/api/org/application', { slug: slug('a'), ...full, businessType: 'person' })
  check((await appOf('a')).registration_number === null, 'a person keeps no registration number')
  await owner('POST', '/api/org/application/submit', { slug: slug('a'), declare: true })
  check((await decide(admin, { action: 'approve', checks, readAt: firstSent })).status === 409 && !(await orgOf('a')).is_host, 'the first one can\'t be approved once another was sent (409)')
  codes.length = 0
  codes.push((await owner('PATCH', '/api/org/update', { name: 'Renamed while read' })).status)
  codes.push((await owner('POST', '/api/auth/organization/update', { organizationId: org.id, data: { name: 'Renamed while read' } })).status)
  check(codes.every(c => c === 400), `its name stands while 82Brands reads it (${codes.join(' ')})`)
  r = await decide(admin, { action: 'approve', checks })
  org = await orgOf('a')
  check(r.status === 200 && org.is_host && org.host_since && org.joined_via === 'self_signup', `approved: a host, still joined by its own sign-up (${r.status})`)
  await look([[`/admin/${slug('a')}`, 'Start here', 'first-steps']], 'a')
  r = await owner('POST', `/api/host/${slug('a')}/products`, { partnershipId: null, name: 'Hill walk', slug: 'hill-walk', kind: 'experience', priceBasis: 'per_person' })
  check(r.status === 200, `and its catalogue opens (${r.status})`)
  check((await decide(admin, { action: 'decline', note: 'Changed our minds about it' })).status === 409 && (await orgOf('a')).is_host, 'a decision stands (409)')
  check((await q(`SELECT 1 FROM audit_log WHERE target_id = $1 AND action = 'application.owner_told' AND details::text ~ 'held|success'`, [org.id])).length === 2, 'its owner was told both times')

  console.log('== one declined')
  await member('PUT', '/api/org/application', { slug: slug('m'), ...full })
  await member('POST', '/api/org/application/submit', { slug: slug('m'), declare: true })
  r = await decide(admin, { action: 'decline', note: 'We only take businesses in the Eastern Region for now.' }, 'm')
  check(r.status === 200 && !(await orgOf('m')).is_host && (await member('PUT', '/api/org/application', { slug: slug('m'), ...full })).status === 409 && (await member('GET', `/api/host/${slug('m')}/products`)).status === 404, `declined: no host, and closed (${r.status})`)
  check((await member('POST', '/api/auth/organization/create', { name: 'Again', slug: slug('again') })).status === 403, 'and can\'t start again under another name (403)')

  await member('POST', '/api/auth/organization/set-active', { organizationId: (await orgOf('m')).id })
  check((await member('DELETE', '/api/org/delete')).status === 409 && await orgOf('m'), 'nor by deleting it (409)')

  r = await decide(admin, { action: 'changes', note: 'We take the Volta Region now. Tell us more.' }, 'm')
  check(r.status === 200 && (await member('PUT', '/api/org/application', { slug: slug('m'), ...full })).status === 200 && !(await orgOf('m')).is_host, `82Brands can open it again (${r.status})`)

  console.log('== an applicant asks us to remove its details (#729)')
  const m = await orgOf('m')
  const removal = (who, id, confirmSlug) => who('POST', `/api/admin/organizations/${id}/remove-application`, { confirmSlug })
  // Its own store holds one live file and one archived, uploaded and archived as the page does
  const inn = await fetch(`${server.H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'origin': MAIN, 'x-forwarded-for': `10.93.0.${++ip}` }, body: JSON.stringify({ email: email('m'), password }) })
  const cookie = inn.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
  const pdf = async () => {
    const form = new FormData()
    form.append('file', new Blob([Buffer.from('%PDF-1.4 signup check')], { type: 'application/pdf' }), `Licence of ${CONTACT}.pdf`)
    const up = await fetch(`${server.H}/api/org/files?slug=${slug('m')}`, { method: 'POST', headers: { cookie, origin: MAIN }, body: form })
    return { status: up.status, id: (await up.json().catch(() => null))?.file?.id }
  }
  const live = await pdf()
  const archived = await pdf()
  await member('DELETE', `/api/org/files/${archived.id}?slug=${slug('m')}`)
  const paths = (await q(`SELECT path FROM file WHERE organization_id = $1`, [m.id])).map(f => join(process.env.NUXT_LOCAL_UPLOAD_DIR ?? './uploads', f.path))
  check(live.status === 200 && archived.status === 200 && paths.length === 2 && paths.every(p => existsSync(p)), `it keeps a file and an archived one (${live.status}, ${paths.map(p => existsSync(p)).join(' ')})`)
  await member('POST', '/api/org/application/submit', { slug: slug('m'), declare: true })
  check((await removal(person(), m.id, slug('m'))).status === 401 && (await removal(member, m.id, slug('m'))).status === 403, 'only a sys-admin: signed out 401, its own owner 403')
  await q(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])
  r = await removal(admin, m.id, slug('m'))
  check(r.status === 403 && /Two-step/.test(r.text), `and only with two-step sign-in (${r.status})`)
  await q(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])
  r = await removal(admin, m.id, slug('m'))
  check(r.status === 409 && r.json?.data?.reason === 'waiting', `one waiting for an answer is answered first (${r.status} ${r.json?.data?.reason})`)
  await decide(admin, { action: 'decline', note: 'They asked us to stop here.' }, 'm')
  r = await removal(admin, m.id, slug('a'))
  check(r.status === 400 && await orgOf('m'), `another address typed: refused (${r.status})`)
  r = await removal(admin, org.id, slug('a'))
  check(r.status === 409 && r.json?.data?.reason === 'taken_on' && await orgOf('a'), `a host is never removed (${r.status} ${r.json?.data?.reason})`)
  r = await removal(admin, (await one(`SELECT id FROM organization WHERE slug = '82brands'`)).id, '82brands')
  check(r.status === 409 && r.json?.data?.reason === 'taken_on', `nor 82Brands (${r.status})`)
  await q(`INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis, booking_mode, status) VALUES (gen_random_uuid(), $1, $1, 'signup-stray', 'experience', 'x', 'per_person', 'instant', 'draft')`, [m.id])
  r = await removal(admin, m.id, slug('m'))
  check(r.status === 409 && r.json?.data?.reason === 'has_records' && /product/.test(r.text) && await one(`SELECT 1 FROM product WHERE organization_id = $1`, [m.id]) && paths.every(p => existsSync(p)), `a product of its own stops it, and nothing is removed (${r.status} ${r.json?.data?.reason})`)
  await q(`DELETE FROM product WHERE organization_id = $1`, [m.id])
  // A stored copy that can't be deleted: a folder where the file should be
  const { id: stuck } = await one(`INSERT INTO file (id, original_name, file_name, mime_type, file_type, size, path, storage_provider, organization_id) VALUES (gen_random_uuid(), 'x.pdf', 'signup-check-stuck', 'application/pdf', 'application', 1, $2, 'local', $1) RETURNING id`, [m.id, `org/${m.id}`])
  r = await removal(admin, m.id, slug('m'))
  const failed = await one(`SELECT details FROM audit_log WHERE target_id = $1 AND action = 'application.removed' ORDER BY id DESC LIMIT 1`, [m.id])
  check(r.status === 502 && await orgOf('m') && await appOf('m') && /"reason":"storage"/.test(failed.details), `a stored file that can't be deleted stops the rest, and is logged (${r.status} ${failed.details})`)
  await q(`DELETE FROM file WHERE id = $1`, [stuck])
  r = await removal(admin, m.id, ` ${slug('m').toUpperCase()} `)
  check(r.status === 200 && r.json.files === 2 && r.json.accounts === 0 && r.json.kept.join() === 'in another business', `removed: two files; its person also belongs to another business, so that account stays (${r.text})`)
  check(!(await orgOf('m')) && !(await one(`SELECT 1 FROM org_application WHERE organization_id = $1`, [m.id])) && !(await one(`SELECT 1 FROM file WHERE organization_id = $1`, [m.id])) && !paths.some(p => existsSync(p)), 'the business, its application and its files are gone, the stored copies too')
  check((await removal(admin, m.id, slug('m'))).status === 404, 'asked again: nothing there (404)')
  const kept = await q(`SELECT action, status, details FROM audit_log WHERE target_id = $1 AND action = 'application.removed'`, [m.id])
  check(kept.filter(k => k.status === 'success').length === 1 && kept.some(k => k.status === 'failure'), `the audit log keeps it, refusals too (${kept.length})`)
  const words = JSON.stringify(await q(`SELECT target_id, details FROM audit_log WHERE target_id = $1 OR target_id = ANY($2)`, [m.id, [live.id, archived.id]]))
  check(words.includes(m.id) && !words.includes(suffix) && !words.includes(CONTACT), 'by its id: no name, address, file name or contact anywhere in its rows')
  // One with an account of its own: the account goes too, and its sign-in with it
  const leaver = person()
  await signUp(leaver, 'l')
  await q(`UPDATE "user" SET email_verified = true WHERE email = $1`, [email('l')])
  await signIn(leaver, 'l')
  await leaver('POST', '/api/auth/organization/set-active', { organizationId: (await orgOf('l')).id })
  const leaverId = (await one(`SELECT id FROM "user" WHERE email = $1`, [email('l')])).id
  await q(`INSERT INTO public.audit_log (user_id, category, action, target_type, target_id, ip_address, user_agent, created_at) VALUES ($2, 'auth', '/sign-up/email', 'email', $1, '10.9.9.9', 'x', now())`, [email('l').toUpperCase(), leaverId])
  r = await removal(admin, (await orgOf('l')).id, slug('l'))
  check(r.status === 200 && r.json.accounts === 1 && !(await orgOf('l')) && !(await one(`SELECT 1 FROM "user" WHERE email = $1`, [email('l')])), `one never sent goes too, with its account (${r.text})`)
  const traces = await q(`SELECT 1 FROM (SELECT target_id, details FROM audit_log UNION ALL SELECT target_id, details FROM public.audit_log) a WHERE target_id ILIKE '%' || $1 || '%' OR details ILIKE '%' || $1 || '%'`, [`signup-l-${suffix}`])
  const rows = await q(`SELECT ip_address, user_agent FROM public.audit_log WHERE user_id::text = $1`, [leaverId])
  check(!traces.length && rows.length > 0 && rows.every(x => !x.ip_address && !x.user_agent), `its email is nowhere in the audit log, nor where it signed in from (${traces.length} traces, ${rows.length} rows kept)`)
  check((await leaver('GET', '/api/org/application?slug=' + slug('l'))).status === 401 && (await signIn(person(), 'l')).status === 401, 'its tab is signed out, and it can\'t sign in')
  check(!(await one(`SELECT 1 FROM audit_log WHERE target_id ILIKE '%@%' AND target_id ILIKE '%' || $1 || '%'`, [suffix])), 'nor does trying keep the address: no email of anyone here is in the audit log')
  // One whose person is named on another business's record: that record, and so the account, stay as they are
  const known = person()
  await signUp(known, 'k')
  const knownId = (await one(`SELECT id FROM "user" WHERE email = $1`, [email('k')])).id
  const record = await one(`SELECT id, tested_by FROM product WHERE organization_id = $1 LIMIT 1`, [senchi])
  await q(`UPDATE product SET tested_by = $2 WHERE id = $1`, [record.id, knownId])
  r = await removal(admin, (await orgOf('k')).id, slug('k'))
  check(r.status === 200 && r.json.accounts === 0 && r.json.kept.join() === 'named on other records' && (await one(`SELECT tested_by FROM product WHERE id = $1`, [record.id])).tested_by === knownId, `someone named on another record keeps the account, and the record its name (${r.text})`)
  await q(`UPDATE product SET tested_by = $2 WHERE id = $1`, [record.id, record.tested_by])

  console.log('== someone who signs up and gives it up')
  const quitter = person()
  await signUp(quitter, 'q')
  await q(`UPDATE "user" SET email_verified = true WHERE email = $1`, [email('q')])
  await signIn(quitter, 'q')
  await quitter('POST', '/api/auth/organization/set-active', { organizationId: (await orgOf('q')).id })
  // As an affiliate its payments would be filed under nobody (#747)
  await q(`INSERT INTO affiliate (id, slug, name, partner_organization_id) SELECT gen_random_uuid(), $1, 'Quitter', id FROM organization WHERE id = $2`, [`quit-${suffix}`, (await orgOf('q')).id])
  r = await quitter('DELETE', '/api/org/delete')
  check(r.status === 409 && /affiliate/.test(r.text) && !!(await orgOf('q')), `a business that is an affiliate can't be deleted (${r.status})`)
  await q(`DELETE FROM affiliate WHERE slug = $1`, [`quit-${suffix}`])
  r = await quitter('DELETE', '/api/org/delete')
  check(r.status === 200 && !(await orgOf('q')), `an unsent application's business can be deleted by its owner (#728, ${r.status})`)
  const page = await quitter('GET', '/admin')
  check(/signup\/business/.test(page.location ?? ''), 'and /admin then asks them to name a business')

  console.log('== a partner\'s request to host waits for 82Brands with the switch on')
  await q(`UPDATE organization SET is_host = false, is_partner = true WHERE id = $1`, [org.id])
  r = await owner('POST', '/api/org/host-request', { slug: slug('a') })
  check(r.status === 200 && r.json?.status === 'pending' && !(await orgOf('a')).is_host, `pending, not a host (${r.text})`)

  const logged = JSON.stringify(await q(`SELECT details, target_id FROM audit_log WHERE action LIKE 'application.%' OR action = 'verification'`))
  check(!logged.includes('0000068') && !logged.includes('000 0068') && !logged.includes(CONTACT) && !logged.includes(suffix + '@example.com'), 'no name, number or address in the audit log')
}
catch (err) {
  console.error(err)
  failures.push(String(err.message))
}
finally {
  const slugs = ['a', 'm', 'second', 'again', 'q', 'l', 'k', 'bad'].map(slug)
  const emails = ['a', 'm', 'bad', 'q', 'l', 'k'].map(email)
  await q(`DELETE FROM product WHERE organization_id IN (SELECT id FROM organization WHERE slug = ANY($1))`, [slugs])
  await q(`UPDATE session SET active_organization_id = NULL WHERE active_organization_id IN (SELECT id FROM organization WHERE slug = ANY($1))`, [slugs])
  await q(`DELETE FROM organization WHERE slug = ANY($1)`, [slugs])
  await q(`DELETE FROM "user" WHERE email = ANY($1)`, [emails])
  if (fileId) await q(`DELETE FROM file WHERE id = $1`, [fileId])
  if (adminId) await q(`UPDATE "user" SET two_factor_enabled = $2 WHERE id = $1`, [adminId, hadTwoFactor])
  await db.end()
  await server.stop()
}
if (failures.length) {
  console.error(`\n${failures.length} host sign-up checks failed`)
  process.exit(1)
}
console.log('\nAll host sign-up checks passed')
