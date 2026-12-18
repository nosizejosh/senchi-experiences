#!/usr/bin/env node
/**
 * Deleting a person is a one-way door (#510, D213): System → Users → Delete
 * goes through /api/admin/users/remove only. Better-Auth's own remove-user is
 * refused; the route needs a sys-admin with two-step sign-in and the person's
 * typed email; never yourself, the last sys-admin or an organisation's only
 * owner; a person with history the database keeps (invitations sent) is
 * refused, not half-deleted; each deletion and refusal is audited, and the
 * audit never holds the email.
 *
 * Usage: node scripts/user-remove-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, NUXT_SUPER_ADMIN_EMAILS and NUXT_SUPER_ADMIN_INITIAL_PASSWORD.
 * Removes what it made. Refuses to run when NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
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
const admin = person(H)
const anon = person(H)
const suffix = randomUUID().slice(0, 6)
const ids = []
let orgId = null
let adminId = null
let adminWasTwoStep = false
const exists = async id => (await db.query(`SELECT 1 FROM "user" WHERE id = $1`, [id])).rowCount === 1
const audit = async (id, status) => (await db.query(`SELECT details FROM audit_log WHERE action = 'user.remove' AND target_id = $1 AND status = $2`, [id, status])).rows

async function make(label) {
  const email = `remove-${label}-${suffix}@example.test`
  const r = await admin('POST', '/api/auth/admin/create-user', { email, password: `Rm-${suffix}-Passw0rd!`, name: `Remove ${label}`, role: 'user' })
  if (r.status !== 200) throw new Error(`create-user ${label} returned ${r.status}`)
  ids.push(r.json.user.id)
  // Sign-in needs a verified email: a made user is marked verified, as a real one is after the link
  await db.query(`UPDATE "user" SET email_verified = true WHERE id = $1`, [r.json.user.id])
  return { id: r.json.user.id, email }
}

try {
  const adminEmail = adminEmails.split(',')[0].trim()
  let r = await admin('POST', '/api/auth/sign-in/email', { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const row = (await db.query(`SELECT id, two_factor_enabled FROM "user" WHERE email = $1`, [adminEmail])).rows[0]
  adminId = row.id
  adminWasTwoStep = row.two_factor_enabled
  await db.query(`UPDATE "user" SET two_factor_enabled = false WHERE id = $1`, [adminId])

  const victim = await make('victim')
  const owner = await make('owner')
  const inviter = await make('inviter')
  const plain = await make('plain')
  const testerUser = await make('tester')

  console.log('== Better-Auth\'s own delete is closed; ours needs two-step sign-in')
  r = await admin('POST', '/api/auth/admin/remove-user', { userId: victim.id })
  check(r.status === 403 && await exists(victim.id), `Better-Auth's remove-user: refused, the person is still there (${r.status})`)
  r = await admin('POST', '/api/admin/users/remove', { userId: victim.id, confirmEmail: victim.email })
  check(r.status === 403 && /Two-step/.test(r.text) && await exists(victim.id), `without two-step sign-in: 403 (${r.status})`)
  await db.query(`UPDATE "user" SET two_factor_enabled = true WHERE id = $1`, [adminId])

  console.log('== the typed email, and who can never be deleted')
  r = await admin('POST', '/api/admin/users/remove', { userId: victim.id, confirmEmail: 'someone-else@example.test' })
  check(r.status === 400 && await exists(victim.id), `the wrong email: 400, still there (${r.status})`)
  r = await admin('POST', '/api/admin/users/remove', { userId: adminId, confirmEmail: adminEmail })
  check(r.status === 409 && await exists(adminId), `yourself: 409 (${r.status})`)
  orgId = randomUUID()
  await db.query(`INSERT INTO organization (id, name, slug) VALUES ($1, $2, $3)`, [orgId, `Remove check ${suffix}`, `remove-check-${suffix}`])
  await db.query(`INSERT INTO member (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'owner')`, [randomUUID(), orgId, owner.id])
  r = await admin('POST', '/api/admin/users/remove', { userId: owner.id, confirmEmail: owner.email })
  check(r.status === 409 && await exists(owner.id), `an organisation's only owner: 409, still there (${r.status})`)
  await db.query(`INSERT INTO invitation (id, organization_id, email, role, status, inviter_id, expires_at) VALUES ($1, $2, $3, 'member', 'pending', $4, now() + interval '1 day')`, [randomUUID(), orgId, `invitee-${suffix}@example.test`, inviter.id])
  r = await admin('POST', '/api/admin/users/remove', { userId: inviter.id, confirmEmail: inviter.email })
  check(r.status === 409 && await exists(inviter.id), `someone who sent invitations: 409 with a reason, not a database error (${r.status} ${r.json?.statusMessage ?? ''})`)
  await db.query(`INSERT INTO tester (id, user_id, status) VALUES ($1, $2, 'active')`, [randomUUID(), testerUser.id])
  r = await admin('POST', '/api/admin/users/remove', { userId: testerUser.id, confirmEmail: testerUser.email })
  check(r.status === 409 && r.json?.data?.reason === 'is_tester' && await exists(testerUser.id), `a tester: 409, still there, their records kept (${r.status})`)
  check((await audit(owner.id, 'failure')).length === 1 && (await audit(inviter.id, 'failure')).length === 1 && (await audit(testerUser.id, 'failure')).length === 1, 'each refusal is audited')

  console.log('== the delete itself')
  await db.query(`INSERT INTO member (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'member')`, [randomUUID(), orgId, victim.id])
  r = await admin('POST', '/api/admin/users/remove', { userId: victim.id, confirmEmail: ` ${victim.email.toUpperCase()} ` })
  check(r.status === 200 && !(await exists(victim.id)), `the right email, whatever its case: deleted (${r.status})`)
  check((await db.query(`SELECT 1 FROM member WHERE user_id = $1`, [victim.id])).rowCount === 0, 'their membership went with them')
  const done = await audit(victim.id, 'success')
  check(done.length === 1 && !done[0].details.includes(victim.email) && !done[0].details.includes('@') && /"role":"user"/.test(done[0].details) && /"memberships":1/.test(done[0].details), `the audit row has their role and memberships, never their email (${done[0]?.details})`)

  console.log('== who may ask')
  const plainCall = person(H)
  r = await plainCall('POST', '/api/auth/sign-in/email', { email: plain.email, password: `Rm-${suffix}-Passw0rd!` })
  // A refused sign-in would make the next line read 401 and look like a refusal for the right reason
  check(r.status === 200, `the plain user signs in (${r.status})`)
  r = await plainCall('POST', '/api/admin/users/remove', { userId: plain.id, confirmEmail: plain.email })
  check(r.status === 403 && await exists(plain.id), `a plain user: 403 (${r.status})`)
  r = await anon('POST', '/api/admin/users/remove', { userId: plain.id, confirmEmail: plain.email })
  check(r.status === 401 && await exists(plain.id), `signed out: 401 (${r.status})`)
}
catch (err) {
  console.error(err)
  failures.push(String(err?.message ?? err))
}
finally {
  if (adminId) await db.query(`UPDATE "user" SET two_factor_enabled = $2 WHERE id = $1`, [adminId, adminWasTwoStep])
  if (orgId) {
    await db.query(`DELETE FROM invitation WHERE organization_id = $1`, [orgId]).catch(() => {})
    await db.query(`DELETE FROM member WHERE organization_id = $1`, [orgId]).catch(() => {})
    await db.query(`DELETE FROM organization WHERE id = $1`, [orgId]).catch(() => {})
  }
  for (const id of ids) {
    await db.query(`DELETE FROM tester WHERE user_id = $1`, [id]).catch(() => {})
    await db.query(`DELETE FROM member WHERE user_id = $1`, [id]).catch(() => {})
    await db.query(`DELETE FROM session WHERE user_id = $1`, [id]).catch(() => {})
    await db.query(`DELETE FROM "user" WHERE id = $1`, [id]).catch(() => {})
  }
  await db.query(`DELETE FROM audit_log WHERE action = 'user.remove' AND target_id = ANY($1)`, [ids]).catch(() => {})
  await db.end()
}
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('\nAll user-removal checks passed')
