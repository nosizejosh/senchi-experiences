/**
 * A migration that moves data (INSERT … SELECT, or UPDATE) is run by a check
 * (#685, from #670's fresh review): migrations run on staging and production
 * by themselves (migrate.yml), and CI starts from an empty database, where
 * such a statement copies nothing and so proves nothing. From 0082 on, a
 * check script or unit test must name the migration's file and run it on
 * data shaped as production's (0082 is run by scripts/ask-help-check.mjs).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../../..')
const migrations = readdirSync(join(root, 'supabase/migrations')).filter(f => /^\d{4}_.*\.sql$/.test(f) && Number(f.slice(0, 4)) >= 82)
const movesData = (sql: string) => /\binsert\s+into\b[\s\S]*?\bselect\b/i.test(sql) || /\bupdate\s+"?\w+"?\s+set\b/i.test(sql)

function filesUnder(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(e => e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)])
}
const checks = [...filesUnder('scripts'), ...filesUnder('tests/unit')].filter(f => /\.(mjs|ts)$/.test(f) && !f.endsWith('data-migrations.test.ts')).map(f => readFileSync(join(root, f), 'utf8'))

describe('a data migration is run by a check (#685)', () => {
  it('finds 0082 as one that moves data', () => {
    expect(migrations.filter(f => movesData(readFileSync(join(root, 'supabase/migrations', f), 'utf8')))).toContain('0082_ask_help_rules.sql')
  })
  it('each one from 0082 on is named by a check script or unit test', () => {
    const unchecked = migrations
      .filter(f => movesData(readFileSync(join(root, 'supabase/migrations', f), 'utf8')))
      .filter(f => !checks.some(text => text.includes(f)))
    expect(unchecked, 'run the migration\'s SQL in a check on data shaped as production\'s (see scripts/ask-help-check.mjs), then name its file there').toEqual([])
  })
})
