/**
 * The smoke test's seeds don't run out (#1014). The made-up lodges, pick-ups and walk end on
 * 8 Feb 2027 on staging; a dozen check scripts use them, so the smoke test loads them past that
 * day. Seen on a database seeded as on 9 February: seven of seven failed without the flag.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../../..')
const read = (f: string) => readFileSync(join(root, f), 'utf8')
const calls = (f: string) => read(f).split('\n').filter(l => /node scripts\/seed-catalogue\.mjs/.test(l))

describe('the seeds the checks use (#1014)', () => {
  it('the smoke test loads them whatever the day, each time it seeds', () => {
    expect(calls('.github/workflows/smoke.yml').length).toBeGreaterThan(1)
    expect(calls('.github/workflows/smoke.yml').filter(l => !l.includes('seed-catalogue.mjs --for-checks'))).toEqual([])
    // And tests nothing only until a date: that check would stop without a sound
    expect(read('.github/workflows/smoke.yml')).not.toMatch(/stockUntil|hostUnitsUntil/)
  })
  it('staging and production never do', () => {
    expect(calls('.github/workflows/migrate.yml').length).toBe(2)
    expect(read('.github/workflows/migrate.yml')).not.toContain('--for-checks')
  })
  it('is refused for production before anything is read or written', () => {
    const r = spawnSync(process.execPath, [join(root, 'scripts/seed-catalogue.mjs'), '--for-checks'], { encoding: 'utf8', env: { PATH: process.env.PATH, NUXT_SITE_ENV: 'production', NUXT_DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none' } })
    expect([r.status, r.stderr.trim()]).toEqual([2, '--for-checks loads test data: never in production'])
  })
  it('every end date in the seed goes through the one test the flag passes', () => {
    expect(read('scripts/seed-catalogue.mjs').match(/toISOString\(\)\.slice\(0, 10\) < /g)).toHaveLength(1)
  })
})
