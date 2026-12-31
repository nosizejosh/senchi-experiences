#!/usr/bin/env node
/**
 * The learnings (#1290, D487): one file each in docs/learnings/, so one chat's
 * new entry never touches another's lines. docs/learnings.md is the front page.
 *
 *   node scripts/learnings.mjs                 the index, newest first; made here, never committed
 *   node scripts/learnings.mjs refund split    only the entries that have all these words
 *   node scripts/learnings.mjs --move          moves each entry still in docs/learnings.md into a file of its own
 *
 * --move made the folder, and serves a branch cut before it: when the merge
 * clashes, keep the branch's own docs/learnings.md whole
 * (git checkout --ours docs/learnings.md) and run it. What is already filed
 * stays as it is; only what the branch added becomes a new file.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { FRONT_HEADINGS, headings } from './pr-guard.mjs'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** "Title (31 Dec 2026, #1308)" → ['2026-12-31', 'Title (#1308)']; no date in it, [null, the heading] */
export function dated (heading) {
  const m = /\((\d{1,2}) ([A-Z][a-z]{2}) (\d{4})(?:, ([^()]*))?\)/.exec(heading)
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1
  if (month < 0) return [null, heading.trim()]
  const date = `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return [date, heading.replace(m[0], m[4] ? `(${m[4]})` : '').replace(/\s+/g, ' ').trim()]
}

/** docs/learnings/<date>-<title>.md, numbered when two share both */
export function entryFile (date, title, taken) {
  let slug = title.replace(/\([^()]*#\d[^()]*\)/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  if (slug.length > 60) slug = slug.slice(0, 61).replace(/-[^-]*$/, '')
  let name = `${date}-${slug}.md`
  for (let n = 2; taken.includes(name); n++) name = `${date}-${slug}-${n}.md`
  return name
}

/**
 * The one-file text as its front page and its new entries. `dateOf(heading)`
 * dates a section that carries none of its own. `filed` are the files already
 * there: a section of theirs gives only the lines it has that they don't.
 */
export function splitLearnings (text, dateOf, filed = {}) {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n')
  const starts = headings(lines)
  const front = [lines.slice(0, starts[0]?.line ?? lines.length)]
  const entries = []
  starts.forEach(({ line, title: heading }, i) => {
    const block = lines.slice(line, starts[i + 1]?.line ?? lines.length)
    if (FRONT_HEADINGS.includes(heading)) { front.push(block); return }
    const [own, title] = dated(heading)
    const date = own ?? dateOf(heading)
    let body = block.slice(1)
    const there = Object.values(filed).filter(t => t.split('\n', 1)[0].endsWith(` — ${title}`)).join('\n')
    if (there) {
      const known = new Set(there.split('\n'))
      const fresh = body.filter(l => l.trim() && !known.has(l))
      if (!fresh.length) return
      // rows on their own are no table: the section's head goes with them
      body = fresh.every(l => l.startsWith('|')) ? [...body.filter(l => l.startsWith('|')).slice(0, 2), ...fresh] : fresh
    }
    const name = entryFile(date, title, [...Object.keys(filed), ...entries.map(e => e.name)])
    entries.push({ name, text: `## ${date} — ${title}\n\n${body.join('\n').trim()}\n` })
  })
  return { front: `${front.map(b => b.join('\n').trim()).filter(Boolean).join('\n\n')}\n`, entries }
}

/** One line an entry, newest first; `words` keeps those that have every one, in the title or the text */
export function index (files, words = []) {
  const wanted = words.map(w => w.toLowerCase())
  return Object.entries(files)
    .filter(([, text]) => wanted.every(w => text.toLowerCase().includes(w)))
    .map(([name, text]) => {
      const [, date, title] = /^## (\d{4}-\d{2}-\d{2}) — (.+)/.exec(text) ?? [null, name.slice(0, 10), name]
      return `${date}  ${title.trim()}  docs/learnings/${name}`
    })
    .sort((a, b) => b.slice(0, 10).localeCompare(a.slice(0, 10)) || a.localeCompare(b))
}

function main (argv) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const front = join(root, 'docs/learnings.md')
  const folder = join(root, 'docs/learnings')
  const names = () => existsSync(folder) ? readdirSync(folder).filter(f => f.endsWith('.md')) : []

  const filed = () => Object.fromEntries(names().map(n => [n, readFileSync(join(folder, n), 'utf8').replace(/\r\n/g, '\n')]))

  if (argv.includes('--move')) {
    /** The day the heading was first written; today for one nobody has committed yet */
    const dateOf = heading => execFileSync('git', ['log', '--reverse', '--format=%as', `-S## ${heading}`, '--', 'docs/learnings.md'], { cwd: root, encoding: 'utf8' }).split('\n')[0]
      || new Date().toISOString().slice(0, 10)
    const moved = splitLearnings(readFileSync(front, 'utf8'), dateOf, filed())
    mkdirSync(folder, { recursive: true })
    for (const e of moved.entries) writeFileSync(join(folder, e.name), e.text)
    writeFileSync(front, moved.front)
    console.log(`Moved ${moved.entries.length} entries into docs/learnings/.`)
    return
  }
  console.log(index(filed(), argv).join('\n') || 'No entry has all of those words.')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2))
