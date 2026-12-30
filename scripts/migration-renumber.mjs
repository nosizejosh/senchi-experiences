#!/usr/bin/env node
/**
 * Gives a migration that hasn't merged yet another number (#1133, D424), so the
 * numbers follow the order the pull requests merge in:
 *
 *   node scripts/migration-renumber.mjs 0149_approvals 0151
 *
 * It renames the .sql file and its snapshot, changes the tag and `idx` in the
 * journal (drizzle-kit names the next migration from the last `idx`), and
 * lists every other line that says the old number, for you to read: a doc's or a
 * test's should change, a different thing with the same digits shouldn't.
 *
 * It never touches a snapshot's parent (`prevId`) or an entry's `when`. A snapshot
 * made from another parent may lack that parent's tables, and a changed `prevId`
 * would hide it: delete the migration and its snapshot and run
 * `npm run db:generate` again. The migration guard says which of the two it is.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const MIGRATIONS = 'supabase/migrations'

/** Renames in `root`, and gives the new tag; throws, with nothing changed, when it can't */
export function renumber(root, tag, number) {
  if (!/^\d{4}$/.test(number ?? '')) throw new Error(`"${number}" isn't a migration number: four digits, like 0151`)
  const dir = join(root, MIGRATIONS)
  const journal = join(dir, 'meta/_journal.json')
  const text = readFileSync(journal, 'utf8')
  const tags = JSON.parse(text).entries.map(e => e.tag)
  if (!tags.includes(tag)) throw new Error(`${tag} isn't in the journal. Its last are ${tags.slice(-3).join(', ')}`)
  const [old] = tag.split('_')
  if (old === number) throw new Error(`${tag} already has that number`)
  const taken = tags.find(t => t.startsWith(`${number}_`))
  if (taken) throw new Error(`${number} is ${taken}'s. Renumber from the last one back, so each number is free when it's needed`)
  const next = `${number}${tag.slice(old.length)}`
  const moves = [[`${tag}.sql`, `${next}.sql`], [`meta/${old}_snapshot.json`, `meta/${number}_snapshot.json`]]
  for (const [from, to] of moves) {
    if (!existsSync(join(dir, from))) throw new Error(`There is no ${MIGRATIONS}/${from}`)
    if (existsSync(join(dir, to))) throw new Error(`${MIGRATIONS}/${to} is there already`)
  }
  // Two entries with one number share one snapshot: moving it would leave the other with none
  const twin = tags.find(t => t !== tag && t.startsWith(`${old}_`))
  if (twin) throw new Error(`${twin} has the number ${old} too, and one snapshot can't be both's: run \`npm run db:generate\` again for ${tag}`)
  for (const [from, to] of moves) renameSync(join(dir, from), join(dir, to))
  const data = JSON.parse(text)
  Object.assign(data.entries.find(e => e.tag === tag), { idx: Number(number), tag: next })
  writeFileSync(journal, JSON.stringify(data, null, 2) + (text.endsWith('\n') ? '\n' : ''))
  return next
}

/** Lines outside the migrations that say the old number, by itself or in a name */
export function mentions(root, tag) {
  const r = spawnSync('git', ['grep', '-nIE', `(^|[^0-9A-Za-z])${tag.split('_')[0]}([^0-9A-Za-z]|$)`, '--', '.', `:!${MIGRATIONS}`, ':!package-lock.json'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status > 1) throw new Error(r.stderr)
  return r.stdout.split('\n').filter(Boolean)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [tag, number] = process.argv.slice(2)
  if (!tag || !number) {
    console.error('Usage: node scripts/migration-renumber.mjs <tag> <new number>, for example 0149_approvals 0151')
    process.exit(2)
  }
  try {
    const next = renumber(process.cwd(), tag, number)
    console.log(`${tag} is now ${next}: the .sql, its snapshot and the journal.`)
    const found = mentions(process.cwd(), tag)
    console.log(found.length ? `\nThese lines say ${tag.split('_')[0]}; change the ones that mean this migration:\n${found.map(l => `  ${l.slice(0, 200)}`).join('\n')}` : 'Nothing else says the old number.')
    console.log('\nThen `npm run db:generate` must say "No schema changes", and the migration guard must pass.')
  }
  catch (e) {
    console.error(e.message)
    process.exit(1)
  }
}
