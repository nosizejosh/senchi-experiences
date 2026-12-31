import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { isCheck, keptBy, said, WATCHED } from '../../../scripts/lib/leftovers.mjs'

// #1290: a check that leaves rows behind makes the next one on the same database fail.
// scripts/lib/leftovers.mjs is loaded into every check the smoke test runs, and fails the one that does

const root = join(__dirname, '../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('what a check may leave behind (#1290)', () => {
  it('watches the atlas, prospects and products', () => {
    expect(Object.keys(WATCHED).sort()).toEqual(['atlas_entry', 'field_prospect', 'product'])
  })

  it('looks at checks, not at seeds, the server or the build', () => {
    for (const p of ['/r/scripts/atlas-check.mjs', '/r/scripts/api-cross-tenant-routes.mjs', 'C:\\r\\scripts\\verify-check.mjs', '/r/scripts/rls-cross-tenant.mjs']) expect(isCheck(p), p).toBe(true)
    for (const p of ['/r/scripts/seed-catalogue.mjs', '/r/.output/server/index.mjs', '/r/scripts/smoke-step.mjs', '/r/node_modules/.bin/nuxt', undefined]) expect(isCheck(p), String(p)).toBe(false)
  })

  it('lets rows stay only where the check\'s own KEEP_ variable says so', () => {
    const source = 'const keep = process.env.KEEP_LIVE === \'1\' // with KEEP_LIVE=1 it stays'
    expect(keptBy(source, {})).toEqual([])
    expect(keptBy(source, { KEEP_LIVE: '1' })).toEqual(['KEEP_LIVE'])
    expect(keptBy(source, { KEEP_LIVE: '0' })).toEqual([])
    expect(keptBy(source, { KEEP_HUNT: '1' })).toEqual([])
    // every check that keeps something names the variable, so it is read from the check itself
    expect(keptBy(read('scripts/ratings-check.mjs'), { KEEP_RATINGS: '1' })).toEqual(['KEEP_RATINGS'])
  })

  it('says which check and which rows', () => {
    const before = new Map([['product 1', 'product smoke-old (1)']])
    // a row is known by its id, so one a check only renamed is not one it left
    const after = new Map([['product 1', 'product smoke-new (1)'], ['atlas_entry 2', 'atlas_entry Zz verify place (2)']])
    expect(said('/r/scripts/verify-check.mjs', before, before)).toBeNull()
    expect(said('/r/scripts/verify-check.mjs', before, after)).toMatch(/verify-check\.mjs left 1 row behind \(#1290\).*\n\s+atlas_entry Zz verify place \(2\)/)
  })

  it('is loaded into every step of the smoke test, here and in CI', () => {
    const job = parse(read('.github/workflows/smoke.yml')).jobs.smoke
    expect(job.env.BASH_ENV).toBe('scripts/lib/smoke-env.sh')
    expect(read('scripts/lib/smoke-env.sh')).toContain('scripts/lib/leftovers.mjs')
  })
})
