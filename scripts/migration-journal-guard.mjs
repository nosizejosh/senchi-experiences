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
 * It also fails a new entry that doesn't follow the one before it (#1133):
 * - its snapshot's `prevId` isn't that entry's snapshot. drizzle-kit makes a
 *   migration from the highest-numbered snapshot file, so with 0131 merged before
 *   0129 the next one was made without 0129's tables and would have made them again;
 * - its number isn't above that entry's, which is what sends drizzle-kit wrong.
 * "Before it" is by `when`, over the base branch as it is now and this branch
 * together. Entries already on the base or on develop are left alone: a few ran
 * out of order, and a release brings them to master as they are.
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

/** Each new entry with the one before it by `when`, over the base branch and the head together. `develop`'s are not new */
function newWithBefore(baseJournal, headJournal, develop) {
  const base = baseJournal?.entries ?? []
  const known = new Set(base.map(e => e.tag))
  const judged = new Set((develop?.entries ?? []).map(e => e.tag))
  const all = [...base, ...(headJournal?.entries ?? []).filter(e => !known.has(e.tag))].sort((a, b) => a.when - b.when)
  return all.map((e, i) => ({ e, i, all })).filter(({ e }) => !known.has(e.tag) && !judged.has(e.tag))
}

/** The new entries whose number isn't above the number of the entry before them */
export function outOfOrder(baseJournal, headJournal, develop) {
  return newWithBefore(baseJournal, headJournal, develop)
    .filter(({ e, i, all }) => i > 0 && Number.parseInt(e.tag, 10) <= Number.parseInt(all[i - 1].tag, 10))
    .map(({ e, i, all }) => ({ tag: e.tag, before: all[i - 1].tag }))
}

/**
 * The new entries whose snapshot wasn't made on the snapshot of the entry before them.
 * `snapshot(tag)` answers { id, prevId }, or null when there is none. `parent` is the
 * entry it was made on, or null when it has no snapshot or its parent isn't here.
 */
export function wrongParents(baseJournal, headJournal, snapshot, develop) {
  return newWithBefore(baseJournal, headJournal, develop).flatMap(({ e, i, all }) => {
    const mine = snapshot(e.tag)
    // The three oldest hand-written migrations have none: the one before is the last that does
    const before = all.slice(0, i).reverse().find(b => snapshot(b.tag))
    if (!before || (mine && mine.prevId === snapshot(before.tag).id)) return []
    const parent = mine && all.find(b => snapshot(b.tag)?.id === mine.prevId)
    return [{ tag: e.tag, parent: parent?.tag ?? null, before: before.tag }]
  })
}

/** Where a migration's snapshot is */
export const snapshotFile = tag => `supabase/migrations/meta/${tag.slice(0, 4)}_snapshot.json`

const show = (sha, file = JOURNAL) => {
  try {
    return JSON.parse(execFileSync('git', ['show', `${sha}:${file}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }))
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
  const base = show(baseSha)
  const develop = show('origin/develop')
  const known = new Set((base?.entries ?? []).map(e => e.tag))
  const read = new Map()
  // Two files can share a number until the chain renumbers them, so each is read from its own side
  const snapshot = (tag) => {
    if (!read.has(tag)) read.set(tag, show(known.has(tag) ? baseSha : headSha, snapshotFile(tag)))
    return read.get(tag)
  }
  const late = lateEntries(base, head)
  for (const e of late) {
    console.error(`::error file=${JOURNAL}::${e.tag} has when ${e.when} (${iso(e.when)}), not later than ${e.latest} (${iso(e.latest)}) on the base branch. drizzle would skip it on any database that already ran a later one.`)
  }
  if (late.length) console.error('Fix: merge the base branch, then set the new entry\'s `when` in the journal to a time after the latest one there (`node -e "console.log(Date.now())"`), keeping the entries in order. Or regenerate the migration after merging.')
  // What comes before a late entry isn't settled until its `when` is
  const numbers = late.length ? [] : outOfOrder(base, head, develop)
  for (const e of numbers) console.error(`::error file=${JOURNAL}::${e.tag} runs after ${e.before}, so its number must be higher: drizzle-kit makes the next migration from the highest-numbered snapshot (#1133).`)
  if (numbers.length) console.error('Fix: node scripts/migration-renumber.mjs <tag> <new number>, in the order they merge.')
  const parents = late.length ? [] : wrongParents(base, head, snapshot, develop)
  for (const e of parents) {
    console.error(`::error file=${snapshotFile(e.tag)}::${e.tag} ${snapshot(e.tag) ? `was made on ${e.parent ?? 'a snapshot that isn\'t in the journal'}, not on ${e.before}, the entry before it: it may make again, or undo, what ${e.before} did` : 'has no snapshot, so the next migration would be made without it'} (#1133).`)
  }
  if (parents.length) console.error('Fix: merge the base branch, delete the migration\'s sql, snapshot and journal entry, run npm run db:generate, and put back by hand what was written by hand (RLS, grants). One written by hand: npm run db:generate -- --custom --name <name>.')
  if (late.length || numbers.length || parents.length) process.exit(1)
  console.log('Migration journal guard passed: each new entry is later than the base branch\'s latest, numbered above the entry before it and made on its snapshot.')
}
