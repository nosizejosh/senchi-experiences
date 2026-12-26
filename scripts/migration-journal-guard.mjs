#!/usr/bin/env node
/**
 * The migration journal guard (#770, D345).
 *
 * drizzle's migrator applies only the migrations whose journal `when` is later
 * than the last one the database ran. Chats reserve migration numbers and merge
 * in any order, so a migration made earlier but merged later (0104 after 0106) is
 * never applied to staging or production, and nothing fails: CI migrates an empty
 * database, where every one runs.
 *
 * This fails a pull request whose new journal entry's `when` is not later than
 * every `when` on the base branch.
 *
 * Usage: node scripts/migration-journal-guard.mjs <base-sha> <head-sha>
 */
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const JOURNAL = 'supabase/migrations/meta/_journal.json'

/**
 * The new entries (by tag) whose `when` is not later than the latest on the base.
 * Returns [] when the pull request adds none, or when every new one is later.
 */
export function lateEntries(baseJournal, headJournal) {
  const base = baseJournal?.entries ?? []
  const known = new Set(base.map(e => e.tag))
  const latest = Math.max(0, ...base.map(e => e.when))
  return (headJournal?.entries ?? [])
    .filter(e => !known.has(e.tag) && !(e.when > latest))
    .map(e => ({ tag: e.tag, when: e.when, latest }))
}

const show = (sha) => {
  try {
    return JSON.parse(execFileSync('git', ['show', `${sha}:${JOURNAL}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  }
  catch {
    return null
  }
}

const iso = ms => new Date(ms).toISOString()

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [baseSha, headSha] = process.argv.slice(2)
  if (!baseSha || !headSha) {
    console.error('Usage: node scripts/migration-journal-guard.mjs <base-sha> <head-sha>')
    process.exit(2)
  }
  const head = show(headSha)
  if (!head) {
    console.error(`::error::${JOURNAL} can't be read at ${headSha}`)
    process.exit(2)
  }
  const late = lateEntries(show(baseSha), head)
  if (!late.length) {
    console.log('Migration journal guard passed: no new entry is older than the base branch\'s latest.')
    process.exit(0)
  }
  for (const e of late) {
    console.error(`::error file=${JOURNAL}::${e.tag} has when ${e.when} (${iso(e.when)}), not later than ${e.latest} (${iso(e.latest)}) on the base branch. drizzle would skip it on any database that already ran a later one.`)
  }
  console.error('Fix: merge the base branch, then set the new entry\'s `when` in the journal to a time after the latest one there (`node -e "console.log(Date.now())"`), keeping the entries in order. Or regenerate the migration after merging.')
  process.exit(1)
}
