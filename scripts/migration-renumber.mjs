#!/usr/bin/env node
/**
 * Gives a migration the number its place in the merge order asks for (#1133).
 * A chat's reserved number is a count, not a name: the Site chain renumbers
 * before the order is given, so numbers, times and parents all run one way.
 *
 *   node scripts/migration-renumber.mjs <tag> <new number>
 *   node scripts/migration-renumber.mjs 0133_organisers 130
 *
 * It renames the sql and the snapshot, and rewrites the journal's tag and idx
 * (drizzle-kit numbers the next migration from the last idx). It then lists
 * every other file that says the old number, for the chain to put right: a
 * number alone can mean something else, so none is changed. Databases keep a
 * migration's time, not its name, so nothing runs twice; one already on
 * develop is refused all the same.
 *
 * It changes neither `when` nor the snapshot's parent, and says when either
 * would fail the migration guard.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JOURNAL, outOfOrder, snapshotFile, wrongParents } from './migration-journal-guard.mjs'

const DIR = 'supabase/migrations'

/** What to rename and the journal after it, or { error }. `exists(path)` and `merged` (tags on develop) come from outside */
export function plan(journal, tag, number, { exists, merged = [] }) {
  const n = String(number)
  if (!/^\d{1,4}$/.test(n)) return { error: `"${number}" isn't a migration number` }
  const entry = journal.entries.find(e => e.tag === tag)
  if (!entry) return { error: `${tag} isn't in the journal` }
  if (merged.includes(tag)) return { error: `${tag} is already on develop: its number stays` }
  const prefix = n.padStart(4, '0')
  const to = `${prefix}${tag.slice(4)}`
  if (to === tag) return { error: `${tag} already has that number` }
  const taken = journal.entries.find(e => e !== entry && e.tag.startsWith(`${prefix}_`))
  if (taken) return { error: `${prefix} is ${taken.tag}: renumber that one first` }
  const files = [[`${DIR}/${tag}.sql`, `${DIR}/${to}.sql`], [snapshotFile(tag), snapshotFile(to)]]
  const missing = files.find(([from]) => !exists(from))
  if (missing) return { error: `${missing[0]} isn't there` }
  // A snapshot has only its number for a name, so one left by a clash would be written over
  const there = files.find(([, dest]) => exists(dest))
  if (there) return { error: `${there[1]} is already there` }
  return {
    to,
    files,
    journal: { ...journal, entries: journal.entries.map(e => e === entry ? { ...e, idx: Number(n), tag: to } : e) }
  }
}

/** The lines of `git grep -n` that say a number as a migration's: 0133, but not 10133 or 0.0133 */
export const saysNumber = (line, tag) => new RegExp(`(?<![\\d.])${tag.slice(0, 4)}(?!\\d)`).test(line.replace(/^[^:]*:\d+:/, ''))

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
  process.chdir(root)
  const [tag, number] = process.argv.slice(2)
  if (!tag || !number) {
    console.error('Usage: node scripts/migration-renumber.mjs <tag> <new number>')
    process.exit(2)
  }
  let base
  try {
    base = JSON.parse(execFileSync('git', ['show', `origin/develop:${JOURNAL}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  }
  catch {
    console.error('origin/develop can\'t be read: git fetch origin develop first')
    process.exit(2)
  }
  const todo = plan(JSON.parse(readFileSync(JOURNAL, 'utf8')), tag, number, { exists: f => existsSync(join(root, f)), merged: base.entries.map(e => e.tag) })
  if (todo.error) {
    console.error(todo.error)
    process.exit(1)
  }
  for (const [from, dest] of todo.files) renameSync(from, dest)
  writeFileSync(JOURNAL, JSON.stringify(todo.journal, null, 2))
  console.log(`${tag} is now ${todo.to}: its sql, its snapshot and the journal.`)

  let lines = []
  try {
    lines = execFileSync('git', ['grep', '-nI', tag.slice(0, 4), '--', '.', `:!${DIR}`, ':!package-lock.json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(l => l && saysNumber(l, tag))
  }
  catch { /* git grep answers 1 when nothing matches */ }
  console.log(lines.length ? `These say ${tag.slice(0, 4)}; change the ones that mean this migration:` : `No other file says ${tag.slice(0, 4)}.`)
  for (const l of lines) console.log(`  ${l.slice(0, 200)}`)

  const snapshot = t => existsSync(snapshotFile(t)) ? JSON.parse(readFileSync(snapshotFile(t), 'utf8')) : null
  for (const e of outOfOrder(base, todo.journal)) console.log(`Still to do: ${e.tag} runs after ${e.before}, so its number must be higher (or its \`when\` earlier).`)
  for (const e of wrongParents(base, todo.journal, snapshot)) console.log(`Still to do: ${e.tag} wasn't made on ${e.before}, the entry before it. Once the order is right, make it again with npm run db:generate and put back what was written by hand.`)
}
