#!/usr/bin/env node
/**
 * The learnings (#1290, D487): one file each in docs/learnings/, so one chat's
 * new entry never touches another's lines. docs/learnings.md is the front page.
 *
 *   node scripts/learnings.mjs                 the index, newest first; made here, never committed
 *   node scripts/learnings.mjs refund split    only the entries that have all these words
 *   node scripts/learnings.mjs --move          moves each entry still in docs/learnings.md into a file of its own
 *
 * --move made the folder, and serves a branch cut before it: merge develop in
 * (merge, don't rebase) and, when docs/learnings.md clashes, run it. The front
 * page comes out as develop has it and the branch's new sections become files.
 * A section the branch changed stays on the front page, named, to be moved by
 * hand: the docs guard holds the pull request until it is.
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

/** The sections of the one-file text that aren't the front page's, as heading → the block */
function sections (text) {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n')
  const starts = headings(lines)
  const front = [lines.slice(0, starts[0]?.line ?? lines.length)]
  const rest = []
  starts.forEach(({ line, title: heading }, i) => {
    const block = lines.slice(line, starts[i + 1]?.line ?? lines.length)
    if (FRONT_HEADINGS.includes(heading)) front.push(block)
    else rest.push({ heading, block })
  })
  return { front: front.map(b => b.join('\n').trim()).filter(Boolean).join('\n\n'), rest }
}

const body = lines => lines.slice(1).join('\n').trim()

/**
 * The one-file text as its front page and its new entries. `dateOf(heading)`
 * dates a section that carries none of its own. For a branch cut before the
 * move, `base` is the file as the branch found it and `filed` the entries there
 * now: a section it didn't touch is dropped, one it changed is `left` on the
 * front page whole, because no script knows which of its lines are the new ones.
 */
export function splitLearnings (text, dateOf, { base = '', filed = {} } = {}) {
  const { front, rest } = sections(text)
  const was = new Map(sections(base).rest.map(s => [s.heading, body(s.block)]))
  const entries = []
  const left = []
  const kept = [front]
  for (const { heading, block } of rest) {
    if (was.get(heading) === body(block)) continue
    const [own, title] = dated(heading)
    const [file, there] = Object.entries(filed).find(([, t]) => t.split('\n', 1)[0].endsWith(` — ${title}`)) ?? []
    if (there != null && body(there.split('\n')) === body(block)) continue
    if (there != null || was.has(heading)) {
      left.push({ heading, file })
      kept.push(block.join('\n').trim())
      continue
    }
    const date = own ?? dateOf(heading)
    const name = entryFile(date, title, [...Object.keys(filed), ...entries.map(e => e.name)])
    entries.push({ name, text: `## ${date} — ${title}\n\n${body(block)}\n` })
  }
  return { front: `${kept.join('\n\n')}\n`, entries, left }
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
    const git = (...args) => {
      try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024 }).trim() }
      catch { return '' }
    }
    /** The day the heading was first written; today for one nobody has committed yet */
    const dateOf = heading => git('log', '--all', '--reverse', '--format=%as', `-S## ${heading}`, '--', 'docs/learnings.md').split('\n')[0]
      || new Date().toISOString().slice(0, 10)
    // Mid-merge the file holds clash marks: read each side whole instead
    const merging = git('rev-parse', '-q', '--verify', 'MERGE_HEAD')
    const file = ref => git('show', `${ref}:docs/learnings.md`)
    const sides = merging ? [file('HEAD'), file('MERGE_HEAD')] : [readFileSync(front, 'utf8')]
    const old = sides.find(t => sections(t).rest.length) ?? sides[0]
    const theirs = sides.find(t => t !== old)
    const from = git('merge-base', 'HEAD', merging ? 'MERGE_HEAD' : 'origin/develop')
    const moved = splitLearnings(old, dateOf, { base: from ? file(from) : '', filed: filed() })
    mkdirSync(folder, { recursive: true })
    for (const e of moved.entries) writeFileSync(join(folder, e.name), e.text)
    // develop's front page, when the other side has moved, with what is left for a person under it
    const page = theirs ? [sections(theirs).front, ...sections(moved.front).rest.map(s => s.block.join('\n').trim())].join('\n\n') + '\n' : moved.front
    writeFileSync(front, page)
    if (theirs && from && sections(old).front !== sections(file(from)).front) console.log('This branch changed the front page too, and it now reads as the other side has it: put your change back by hand.')
    console.log(`Filed ${moved.entries.length} new ${moved.entries.length === 1 ? 'entry' : 'entries'} into docs/learnings/.`)
    for (const l of moved.left) console.log(`Left on the front page: "${l.heading}" was changed here. Put your new lines in a file of their own${l.file ? ` (or right an old one in docs/learnings/${l.file})` : ''}, then delete the section.`)
    return
  }
  console.log(index(filed(), argv).join('\n') || 'No entry has all of those words.')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2))
