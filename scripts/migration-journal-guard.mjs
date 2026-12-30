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
 * It also fails one whose place in the chain is wrong (#1133, D424). drizzle-kit
 * takes the highest-numbered snapshot as the parent of the next migration, not the
 * journal's last, so when numbers and journal disagree the next `db:generate` starts
 * from the wrong tables and makes some of them again. Each new entry comes after
 * all of the base's, has a number higher than every one before it, and a snapshot
 * whose `prevId` is the id of the snapshot just before it in the journal. Its `idx`
 * is its number, since drizzle-kit names the next file from the last `idx`.
 *
 * Usage: node scripts/migration-journal-guard.mjs <base-sha> <head-sha> [<head branch>]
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

const numberOf = tag => tag.split('_')[0]

/**
 * What the order is held to. A release takes to master what develop has checked
 * already, a few old entries out of order with it, and those can't be put right
 * once staging has run them.
 */
export const chainOnto = (headRef, base) => (/^release\//.test(headRef ?? '') ? 'origin/develop' : base)

/** The snapshot drizzle-kit writes beside a migration: 0146_scout_packs → 0146_snapshot.json */
export const snapshotFile = tag => `supabase/migrations/meta/${numberOf(tag)}_snapshot.json`

/**
 * What is wrong with the place of each entry the pull request adds (#1133, D424).
 * `snapshotOf(tag)` gives that migration's snapshot, or null.
 * Entries already on the base are left alone: a few old ones have no snapshot or
 * went in out of order, and rewriting them would help nobody.
 */
export function chainProblems(baseJournal, headJournal, snapshotOf) {
  const known = new Set((baseJournal?.entries ?? []).map(e => e.tag))
  const entries = headJournal?.entries ?? []
  if (entries.every(e => known.has(e.tag))) return []
  const here = new Set(entries.map(e => e.tag))
  const missing = [...known].filter(t => !here.has(t))
  if (missing.length) return [{ tag: missing[0], why: `is on the base branch and not in this journal${missing.length > 1 ? `, with ${missing.length - 1} more` : ''}: merge the base branch first` }]

  const out = []
  entries.forEach((e, i) => {
    if (known.has(e.tag)) return
    const before = entries.slice(0, i)
    const later = entries.slice(i + 1).find(x => known.has(x.tag))
    if (later) out.push({ tag: e.tag, why: `comes before ${later.tag}, which is already on the base branch: new entries go last` })
    const highest = before.reduce((a, b) => (a && Number(numberOf(a.tag)) >= Number(numberOf(b.tag)) ? a : b), null)
    if (highest && Number(numberOf(e.tag)) <= Number(numberOf(highest.tag))) out.push({ tag: e.tag, why: `comes after ${highest.tag} in the journal, so its number must be higher` })
    if (e.idx !== Number(numberOf(e.tag))) out.push({ tag: e.tag, why: `has idx ${e.idx}, which must be its number, ${Number(numberOf(e.tag))}: drizzle-kit names the next migration from it` })
    const snapshot = snapshotOf(e.tag)
    if (!snapshot) {
      out.push({ tag: e.tag, why: `has no ${snapshotFile(e.tag)}, so its parent can't be checked` })
      return
    }
    const parent = before.findLast(b => snapshotOf(b.tag))
    if (parent && snapshot.prevId !== snapshotOf(parent.tag).id) out.push({ tag: e.tag, why: `was made from another parent: its snapshot's prevId is ${snapshot.prevId}, and ${parent.tag}, just before it in the journal, is ${snapshotOf(parent.tag).id}` })
  })
  return out
}

const show = (sha, file = JOURNAL) => {
  try {
    return JSON.parse(execFileSync('git', ['show', `${sha}:${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }))
  }
  catch {
    return null
  }
}

const iso = ms => new Date(ms).toISOString()

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [baseSha, headSha, headRef] = process.argv.slice(2)
  if (!baseSha || !headSha) {
    console.error('Usage: node scripts/migration-journal-guard.mjs <base-sha> <head-sha> [<head branch>]')
    process.exit(2)
  }
  const head = show(headSha)
  if (!head) {
    console.error(`::error::${JOURNAL} can't be read at ${headSha}`)
    process.exit(2)
  }
  const base = show(baseSha)
  const late = lateEntries(base, head)
  // A migration the base has is read there: a branch that waited can hold an older copy of its snapshot
  const onto = chainOnto(headRef, baseSha)
  const before = onto === baseSha ? base : show(onto)
  if (!before && onto !== baseSha) {
    console.error(`::error::${JOURNAL} can't be read at ${onto}`)
    process.exit(2)
  }
  const onBase = new Set((before?.entries ?? []).map(e => e.tag))
  const seen = new Map()
  const wrong = chainProblems(before, head, (tag) => {
    if (!seen.has(tag)) seen.set(tag, show(onBase.has(tag) ? onto : headSha, snapshotFile(tag)))
    return seen.get(tag)
  })
  if (!late.length && !wrong.length) {
    console.log('Migration journal guard passed: every new entry is later than the base branch\'s latest, numbered after it and made from the one before it.')
    process.exit(0)
  }
  for (const e of late) {
    console.error(`::error file=${JOURNAL}::${e.tag} has when ${e.when} (${iso(e.when)}), not later than ${e.latest} (${iso(e.latest)}) on the base branch. drizzle would skip it on any database that already ran a later one.`)
  }
  for (const e of wrong) console.error(`::error file=${JOURNAL}::${e.tag} ${e.why}.`)
  if (late.length) console.error('Fix: merge the base branch, then set the new entry\'s `when` in the journal to a time after the latest one there (`node -e "console.log(Date.now())"`), keeping the entries in order. Or regenerate the migration after merging.')
  if (wrong.length) console.error('Fix the order: merge the base branch, keep its entries first, then `node scripts/migration-renumber.mjs <tag> <next number>`. A wrong parent means the snapshot may lack tables: delete the new migration and its snapshot and run `npm run db:generate` again (docs/code/18-git-flow.md, "Migrations in a chain").')
  process.exit(1)
}
