#!/usr/bin/env node
/**
 * The migration guard's search for destructive statements (D29, D88): a branch's
 * new or changed migrations may only add, since they run against the database by
 * themselves while the old code is still serving. Dropping (a constraint too,
 * even to add it back with new rules: #347, D173), renaming, retyping and
 * truncating need Josh's `destructive-migration-approved` label. One script, so
 * that the workflow and scripts/ready.mjs refuse the same things (#1385).
 *
 * Usage: APPROVED=true|false node scripts/migration-destructive-guard.mjs <base-sha> <head-sha>
 */
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export const DESTRUCTIVE = /DROP[ \t\n\v\f\r]+(TABLE|COLUMN|SCHEMA|TYPE|CONSTRAINT)|RENAME[ \t\n\v\f\r]+(TO|COLUMN)|ALTER[ \t\n\v\f\r]+COLUMN[^;]*[ \t\n\v\f\r]TYPE[ \t\n\v\f\r]|TRUNCATE/gi

/** The destructive statements in a migration. Read as one line, so one split over lines is still seen */
export const found = sql => String(sql).replaceAll('\n', ' ').match(DESTRUCTIVE) ?? []
export const destructive = sql => found(sql).length > 0

/** The migrations `head` adds or changes since it left `base`, and those with something refused in them */
export function inBranch(base, head) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const files = git('diff', '--name-only', '--diff-filter=AM', `${base}...${head}`, '--', 'supabase/migrations/*.sql').split('\n').filter(Boolean)
  const bad = []
  const statements = []
  for (const f of files) {
    // git shows a link as its target's name, not the SQL a database would run: refused
    const hits = git('ls-tree', head, '--', f).startsWith('120000 ') ? ['a link, not SQL'] : found(git('show', `${head}:${f}`))
    if (hits.length) bad.push(f)
    statements.push(...hits)
  }
  return { files, bad, statements }
}

/** Whether it passes, in one line for Proof; Josh's label allows what was found */
export function verdict({ files, bad }, approved) {
  const what = `destructive statement in ${bad.join(', ')}`
  if (bad.length) return approved
    ? { ok: true, line: `migration guard: ${what}, allowed by \`destructive-migration-approved\``, more: [] }
    : { ok: false, line: `migration guard: ${what}`, more: ['Migrations must only add (CLAUDE.md rule 6, D29). Split the change: add the new shape, move the code, drop later with Josh\'s approval label.'] }
  return { ok: true, line: `migration guard: ${files.length ? `${files.length} new or changed migration${files.length === 1 ? '' : 's'}, no destructive statement` : 'no migration changes'}`, more: [] }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [base, head] = process.argv.slice(2)
  if (!base || !head) {
    console.error('Usage: node scripts/migration-destructive-guard.mjs <base-sha> <head-sha>')
    process.exit(2)
  }
  const result = inBranch(base, head)
  if (result.files.length) console.log(['Migrations in this pull request:', ...result.files].join('\n'))
  for (const s of result.statements) console.log(s)
  for (const f of result.bad) console.log(`::error file=${f}::Destructive statement in ${f}`)
  const v = verdict(result, process.env.APPROVED === 'true')
  console.log([v.line, ...v.more].join('\n'))
  if (!v.ok) process.exit(1)
}
