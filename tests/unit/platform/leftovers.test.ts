import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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

// The whole path, as a smoke step takes it: BASH_ENV, NODE_OPTIONS, the module, psql. psql is a stand-in
describe.skipIf(process.platform === 'win32')('the guard as a step runs it (#1290)', () => {
  /** Runs a check that does nothing; the stand-in answers the first look with `first` and the second with `second` */
  function step(first: string, second: string, env: Record<string, string> = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'leftovers-'))
    try {
      mkdirSync(join(dir, 'scripts/lib'), { recursive: true })
      for (const f of ['leftovers.mjs', 'smoke-env.sh']) copyFileSync(join(root, 'scripts/lib', f), join(dir, 'scripts/lib', f))
      writeFileSync(join(dir, 'scripts/x-check.mjs'), 'console.log(\'its own checks passed\')\nprocess.exit(0)\n')
      writeFileSync(join(dir, 'psql'), `#!/bin/sh\nif [ -f asked ]; then ${second}; else touch asked; ${first}; fi\n`, { mode: 0o755 })
      // a script file, as GitHub runs a step: `bash -c` with a socket for stdin reads ~/.bashrc and skips BASH_ENV
      writeFileSync(join(dir, 'step.sh'), 'node scripts/x-check.mjs\n')
      const run = spawnSync('bash', ['-eo', 'pipefail', 'step.sh'], {
        cwd: dir, encoding: 'utf8',
        env: { PATH: `${dir}:${process.env.PATH}`, BASH_ENV: 'scripts/lib/smoke-env.sh', NUXT_DATABASE_URL: 'postgres://u:not-a-real-password@localhost/db', ...env }
      })
      return { status: run.status, said: `${run.stdout}${run.stderr}` }
    }
    finally { rmSync(dir, { recursive: true, force: true }) }
  }
  const one = 'printf \'product\\t1\\tsmoke-old\\n\''
  const two = 'printf \'product\\t1\\tsmoke-old\\natlas_entry\\t2\\tZz place\\n\''
  const gone = (why: string) => `echo 'ERROR:  ${why}' >&2; exit 1`

  it('passes a check that left nothing and fails one that left a row', () => {
    expect(step(one, one).status).toBe(0)
    const left = step(one, two)
    expect(left.status).toBe(1)
    expect(left.said).toContain('atlas_entry Zz place (2)')
  })

  it('fails in CI when it couldn\'t look, and only says so elsewhere', () => {
    for (const [first, second] of [[gone('column "name" does not exist'), one], [one, gone('the server closed the connection')]]) {
      expect(step(first!, second!, { CI: 'true' }).status).toBe(1)
      const here = step(first!, second!)
      expect(here.status).toBe(0)
      expect(here.said).toContain('not looked for')
    }
  })

  it('takes a database with no tables yet as holding nothing', () => {
    expect(step(gone('relation "product" does not exist'), one, { CI: 'true' }).status).toBe(1)
    expect(step(gone('relation "product" does not exist'), 'printf \'\'', { CI: 'true' }).status).toBe(0)
  })

  it('never prints the database\'s address', () => {
    for (const [first, second] of [[gone('no'), one], [one, gone('no')]]) expect(step(first!, second!, { CI: 'true' }).said).not.toContain('not-a-real-password')
  })
})
