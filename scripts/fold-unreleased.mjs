#!/usr/bin/env node
/**
 * A release's notes from the entries in docs/unreleased/ (#799, D379). On the
 * release branch:
 *
 *   node scripts/fold-unreleased.mjs                                  shows the section, changes nothing
 *   node scripts/fold-unreleased.mjs "0.8.0 — 4 Jan 2027 — A title"   writes it at the top of docs/releases.md
 *                                                                     and removes the entries it holds
 *
 * Then tidy the section by hand. The docs guard fails a release that leaves
 * entries behind.
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { foldUnreleased, UNRELEASED_ENTRY } from '../layers/shared/shared/utils/unreleased.ts'

const docs = process.env.DOCS_DIR ?? join(import.meta.dirname, '../docs')
const folder = join(docs, 'unreleased')
// Where entries went before D379: folded with the rest by the first release after it, then gone
const old = join(docs, 'unreleased.md')
const files = readdirSync(folder).filter(f => UNRELEASED_ENTRY.test(f))
const section = foldUnreleased(existsSync(old) ? readFileSync(old, 'utf8') : '', files.map(file => ({ file, md: readFileSync(join(folder, file), 'utf8') })))
const heading = process.argv[2]

if (!heading) console.log(section)
else {
  const problem = !/^\d+\.\d+\.\d+ — \d{1,2} [A-Z][a-z]{2} \d{4} — \S/.test(heading) ? 'The heading reads "0.8.0 — 4 Jan 2027 — A title".'
    : !/^\*\*/m.test(section) ? 'There is nothing unreleased to fold.'
      : null
  const releases = join(docs, 'releases.md')
  const was = readFileSync(releases, 'utf8')
  const again = was.includes(`\n## ${heading.split(' — ')[0]} — `)
  if (problem || again) {
    console.error(problem ?? `docs/releases.md already has ${heading.split(' — ')[0]}.`)
    process.exit(1)
  }
  const at = was.search(/^## /m)
  const body = section.replace('## Unreleased', `## ${heading}`)
  writeFileSync(releases, at < 0 ? `${was.trimEnd()}\n\n${body}` : `${was.slice(0, at)}${body}\n${was.slice(at)}`)
  for (const f of files) rmSync(join(folder, f))
  rmSync(old, { force: true })
  console.log(`docs/releases.md: ${heading.split(' — ')[0]} from ${files.length} ${files.length === 1 ? 'entry' : 'entries'}. Tidy it by hand, then commit.`)
}
