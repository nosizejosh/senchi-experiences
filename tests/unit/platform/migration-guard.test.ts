import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { destructive, verdict } from '../../../scripts/migration-destructive-guard.mjs'

/**
 * The migration guard's search for destructive statements (D29, D88): what needs
 * Josh's `destructive-migration-approved` label, a dropped constraint included
 * even when it is added back (#347, D173). One script, run by the workflow and
 * by ready.mjs (#1385).
 */
const root = join(import.meta.dirname, '../../..')
const REFUSED = [
  'DROP TABLE "x";',
  'DROP SCHEMA "x";',
  'DROP TYPE "x";',
  'ALTER TABLE "x" DROP COLUMN "y";',
  'ALTER TABLE "interest_signup" DROP CONSTRAINT "interest_signup_theme_id_theme_id_fk";',
  'ALTER TABLE "x" DROP CONSTRAINT IF EXISTS "y" CASCADE;',
  'ALTER TABLE "x" RENAME TO "z";',
  'ALTER TABLE "x" RENAME COLUMN "a" TO "b";',
  'ALTER TABLE "x" ALTER COLUMN "a" SET DATA TYPE integer;',
  'TRUNCATE "x";'
]
const ADDITIONS = [
  'ALTER TABLE "x" ADD COLUMN "y" text;',
  'CREATE TABLE "x" ("id" uuid PRIMARY KEY);',
  'ALTER TABLE "x" ADD CONSTRAINT "y" FOREIGN KEY ("a") REFERENCES "z"("id") ON DELETE restrict;',
  'CREATE INDEX "x_idx" ON "x" ("a");',
  'ALTER TABLE "x" ALTER COLUMN "a" SET NOT NULL;'
]

describe('migration guard (#347, D173)', () => {
  it('flags each refused statement, in any case and split over lines too', () => {
    for (const sql of REFUSED) {
      for (const way of [sql, sql.toLowerCase(), sql.replaceAll(' ', '\n'), sql.replaceAll(' ', '\r\n  ')]) expect(destructive(way), way).toBe(true)
    }
  })

  it('lets additions through', () => {
    for (const sql of ADDITIONS) expect(destructive(sql), sql).toBe(false)
    expect(destructive(ADDITIONS.join('\n'))).toBe(false)
  })

  it('fails on a finding, unless Josh\'s label is on the pull request', () => {
    const found = { files: ['supabase/migrations/0002_b.sql'], bad: ['supabase/migrations/0002_b.sql'] }
    expect(verdict(found, false)).toMatchObject({ ok: false, line: 'migration guard: destructive statement in supabase/migrations/0002_b.sql' })
    expect(verdict(found, true)).toMatchObject({ ok: true, line: 'migration guard: destructive statement in supabase/migrations/0002_b.sql, allowed by `destructive-migration-approved`' })
    expect(verdict({ files: found.files, bad: [] }, false)).toMatchObject({ ok: true, line: 'migration guard: 1 new or changed migration, no destructive statement' })
    expect(verdict({ files: [], bad: [] }, false)).toMatchObject({ ok: true, line: 'migration guard: no migration changes' })
  })

  it('run on a branch, reads only the migrations it adds or changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'guard-'))
    const git = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim()
    const commit = (files: Record<string, string>) => {
      for (const [rel, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, rel)), { recursive: true })
        writeFileSync(join(dir, rel), text)
      }
      git('add', '-A')
      git('commit', '-qm', 'x')
      return git('rev-parse', 'HEAD')
    }
    const run = (base: string, head: string, approved = 'false') => spawnSync(process.execPath, [join(root, 'scripts/migration-destructive-guard.mjs'), base, head], { cwd: dir, encoding: 'utf8', env: { ...process.env, APPROVED: approved } })
    git('init', '-q')
    const base = commit({ 'supabase/migrations/0001_a.sql': 'DROP TABLE "old";\n' })
    const added = commit({ 'supabase/migrations/0002_b.sql': ADDITIONS.join('\n') })
    expect(run(base, added).status).toBe(0)
    const bad = commit({ 'supabase/migrations/0003_c.sql': 'ALTER TABLE "x"\n  DROP\n  COLUMN "y";\n' })
    const refused = run(base, bad)
    expect(refused.status).toBe(1)
    expect(refused.stdout).toContain('::error file=supabase/migrations/0003_c.sql::Destructive statement in supabase/migrations/0003_c.sql')
    expect(refused.stdout).not.toContain('0001_a')
    expect(run(base, bad, 'true').status).toBe(0)
    // A link would be read as its target's name, not the SQL a database would run
    symlinkSync('../../payload.txt', join(dir, 'supabase/migrations/0004_d.sql'))
    const linked = commit({ 'payload.txt': 'DROP TABLE "x";\n' })
    const link = run(bad, linked)
    expect(link.status).toBe(1)
    expect(link.stdout).toContain('Destructive statement in supabase/migrations/0004_d.sql')
    // A base it can't read fails, never passes
    expect(run('nothing-such', bad).status).not.toBe(0)
  })

  it('is what the workflow and ready.mjs both run (#1385)', () => {
    expect(readFileSync(join(root, '.github/workflows/migration-guard.yml'), 'utf8')).toContain('run: node scripts/migration-destructive-guard.mjs "$BASE_SHA" "$HEAD_SHA"')
    expect(readFileSync(join(root, 'scripts/ready.mjs'), 'utf8')).toMatch(/verdict\(inBranch\(/)
  })
})
