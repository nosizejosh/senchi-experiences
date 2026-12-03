#!/usr/bin/env node
/**
 * Cross-tenant check for the catalogue tables (issues #22 and #74).
 *
 * Builds two hosts (A, B) and one partner (P, supplying A only) inside one
 * transaction, then reads every catalogue table as each member through the
 * `authenticated` role, the way the RLS client does. Also proves the
 * database refuses rows that mix organisations. Everything is rolled back,
 * so it leaves no data behind.
 *
 * Usage: NUXT_DATABASE_URL=postgres://… node scripts/rls-cross-tenant.mjs
 * Runs in CI (smoke.yml) against a throwaway database. Refuses to run when
 * NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const url = process.env.NUXT_DATABASE_URL
if (!url) {
  console.error('NUXT_DATABASE_URL is not set')
  process.exit(2)
}

const client = new pg.Client({ connectionString: url })
const failures = []
const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
  if (!ok) failures.push(label)
}

const id = () => randomUUID()
const A = id(), B = id(), P = id()
const uA = id(), uB = id(), uP = id(), uNone = id()
const partnershipAP = id()
const prodAOwn = id(), prodAP = id(), prodB = id()

/** Count rows of `table` visible to `userId` through RLS (null = signed out) */
async function visible(table, userId) {
  await client.query('SAVEPOINT look')
  try {
    if (userId) {
      await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId])
      await client.query('SET LOCAL ROLE authenticated')
    } else {
      await client.query(`SELECT set_config('request.jwt.claim.sub', '', true)`)
      await client.query('SET LOCAL ROLE anon')
    }
    const { rows } = await client.query(`SELECT count(*)::int AS n FROM "${table}"`)
    return rows[0].n
  } catch (e) {
    return `error: ${e.message}`
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT look')
  }
}

/** True if the statement is refused by the database */
async function refused(sql, params) {
  await client.query('SAVEPOINT bad')
  try {
    await client.query(sql, params)
    return false
  } catch {
    return true
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT bad')
  }
}

await client.connect()
await client.query('BEGIN')
try {
  // Fixture
  for (const [org, name, host, partner] of [[A, 'Host A', true, false], [B, 'Host B', true, false], [P, 'Partner P', false, true]]) {
    await client.query(
      `INSERT INTO organization (id, name, slug, is_host, is_partner) VALUES ($1, $2, $3, $4, $5)`,
      [org, name, `rls-${org.slice(0, 8)}`, host, partner]
    )
  }
  for (const [u, org] of [[uA, A], [uB, B], [uP, P], [uNone, null]]) {
    await client.query(`INSERT INTO "user" (id, name, email) VALUES ($1, 'RLS check', $2)`, [u, `rls-${u}@example.invalid`])
    if (org) await client.query(`INSERT INTO member (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'owner')`, [id(), org, u])
  }
  await client.query(`INSERT INTO partnership (id, host_organization_id, partner_organization_id) VALUES ($1, $2, $3)`, [partnershipAP, A, P])
  await client.query(`INSERT INTO partner_profile (id, organization_id, partner_type) VALUES ($1, $2, 'cruise')`, [id(), P])
  const product = (pid, org, supplier, partnership, slug) => client.query(
    `INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis)
     VALUES ($1, $2, $3, $4, $5, 'experience', $5, 'per_person')`,
    [pid, org, supplier, partnership, slug]
  )
  await product(prodAOwn, A, A, null, 'a-own')
  await product(prodAP, A, P, partnershipAP, 'a-from-p')
  await product(prodB, B, B, null, 'b-own')
  for (const [pid, org] of [[prodAOwn, A], [prodAP, A], [prodB, B]]) {
    await client.query(
      `INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
       VALUES ($1, $2, $3, '{6}', '{09:00}', 10, current_date)`,
      [id(), org, pid]
    )
    await client.query(
      `INSERT INTO schedule_exception (id, organization_id, product_id, on_date) VALUES ($1, $2, $3, current_date)`,
      [id(), org, pid]
    )
    await client.query(
      `INSERT INTO slot (id, organization_id, product_id, on_date, start_time, capacity) VALUES ($1, $2, $3, current_date, '09:00', 10)`,
      [id(), org, pid]
    )
    await client.query(
      `INSERT INTO product_save_day (id, organization_id, product_id, on_date, saves) VALUES ($1, $2, $3, current_date, 1)`,
      [id(), org, pid]
    )
  }
  const themeId = id()
  await client.query(`INSERT INTO theme (id, slug, name) VALUES ($1, $2, 'RLS check')`, [themeId, `rls-${themeId}`])
  await client.query(
    `INSERT INTO interest_signup (id, theme_id, phone, consent_at) VALUES ($1, $2, '+233200000000', now())`,
    [id(), themeId]
  )

  // Who sees what: [table, A's member, B's member, P's member, no organisation]
  const expected = [
    ['product', 2, 1, 1, 0],
    ['schedule_rule', 2, 1, 1, 0],
    ['schedule_exception', 2, 1, 1, 0],
    ['slot', 2, 1, 1, 0],
    ['product_save_day', 2, 1, 1, 0],
    ['partner_profile', 1, 0, 1, 0],
    ['partnership', 1, 0, 1, 0],
    ['interest_signup', 0, 0, 0, 0]
  ]
  for (const [table, ...counts] of expected) {
    const users = [uA, uB, uP, uNone]
    const names = ['host A', 'host B', 'partner P', 'no organisation']
    for (let i = 0; i < users.length; i++) {
      const n = await visible(table, users[i])
      check(n === counts[i], `${table}: ${names[i]} sees ${counts[i]} (got ${n})`)
    }
  }
  check(await visible('interest_signup', null) === 0, 'interest_signup: signed out sees nothing')
  check(await visible('product', null) === 0 || String(await visible('product', null)).startsWith('error'), 'product: signed out sees nothing')
  check((await visible('theme', null)) >= 1, 'theme: signed out can read themes')

  // Tenants cannot write through RLS (the server writes after its own checks)
  await client.query('SAVEPOINT w')
  await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uA])
  await client.query('SET LOCAL ROLE authenticated')
  // No write policy: an update is either refused or changes no rows
  let changed = 0
  await client.query('SAVEPOINT u')
  try {
    changed = (await client.query(`UPDATE product SET name = 'x' WHERE id = $1`, [prodAOwn])).rowCount
  } catch {
    changed = 0
  }
  await client.query('ROLLBACK TO SAVEPOINT u')
  check(changed === 0, `product: a tenant connection changes no rows (changed ${changed})`)
  await client.query('ROLLBACK TO SAVEPOINT w')

  // The database refuses rows that mix organisations
  check(await refused(
    `INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
     VALUES ($1, $2, $3, '{1}', '{}', 5, current_date)`, [id(), B, prodAOwn]
  ), 'schedule_rule for host A\'s product filed under host B is refused')
  check(await refused(
    `INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis)
     VALUES ($1, $2, $3, $4, 'b-from-p', 'meal', 'x', 'per_person')`, [id(), B, P, partnershipAP]
  ), 'host B cannot list P\'s product under host A\'s partnership')
  check(await refused(
    `INSERT INTO product (id, organization_id, supplier_organization_id, slug, kind, name, price_basis)
     VALUES ($1, $2, $3, 'p-no-deal', 'meal', 'x', 'per_person')`, [id(), A, P]
  ), 'a partner\'s product without a partnership is refused')
  check(await refused(`UPDATE product SET status = 'published' WHERE id = $1`, [prodAOwn]),
    'publishing without a written rate, terms, test and price is refused')
} finally {
  await client.query('ROLLBACK')
  await client.end()
}

if (failures.length) {
  console.error(`\n${failures.length} cross-tenant check(s) failed`)
  process.exit(1)
}
console.log('\nAll cross-tenant checks passed')
