/**
 * One file for each learning (D487, #1290): a new entry lands without touching
 * another's lines. Six pull requests of one batch had clashed six times in the
 * one file they all appended to.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { entryFile, index, splitLearnings } from '../../../scripts/learnings.mjs'
import { checkLearnings, checkPullRequest, FRONT_HEADINGS } from '../../../scripts/pr-guard.mjs'

const root = join(__dirname, '../../..')
const read = (f: string) => readFileSync(join(root, f), 'utf8')
const files = () => Object.fromEntries(readdirSync(join(root, 'docs/learnings')).map(f => [f, read(`docs/learnings/${f}`)]))

const FRONT = '# Learnings\n\nRead this.\n\n## Habits that would have saved most of the time\n\n1. Reproduce it.\n\n## How to reproduce a production problem locally\n\n```bash\n## not a heading\nnpm run build\n```\n'
const ENTRY = '## 2026-12-31 — A month\'s end fell on a check (#1308)\n\n| What | Why |\n|---|---|\n| red | dates |\n'
const guard = (more: object) => checkLearnings({ learnings: FRONT, learningFiles: { '2026-12-31-a-months-end.md': ENTRY }, ...more })

describe('the guard on learnings', () => {
  it('lets a new entry in, and an old one be put right', () => {
    expect(guard({})).toEqual([])
    expect(guard({ newFiles: ['docs/learnings/2026-12-31-a-months-end.md'], added: { 'docs/learnings/2026-12-31-a-months-end.md': ENTRY.split('\n') } })).toEqual([])
    expect(guard({ added: { 'docs/learnings/2026-12-31-a-months-end.md': ['| red | the dates |', 'A note under it.'] }, removed: { 'docs/learnings/2026-12-31-a-months-end.md': ['| red | dates |'] } })).toEqual([])
  })

  it('refuses a new learning written into another\'s file', () => {
    expect(guard({ added: { 'docs/learnings/2026-12-31-a-months-end.md': ['| another | thing |'] } })).toEqual([expect.stringContaining('2026-12-31-a-months-end.md gains a table row')])
  })

  it('refuses one written into the front page, as a section or a row', () => {
    expect(guard({ learnings: `${FRONT}\n## A new trap (31 Dec 2026)\n\nText.\n` })).toEqual([expect.stringContaining('"A new trap (31 Dec 2026)"')])
    expect(guard({ learnings: `${FRONT}\n| a row | here |\n` })).toEqual([expect.stringContaining('table row')])
  })

  it('refuses a file the index couldn\'t read', () => {
    for (const [name, body] of [['notes.md', ENTRY], ['2026-12-30-a.md', ENTRY], ['2026-12-31-a.md', 'No heading\n'], ['2026-12-31-a.md', `${ENTRY}\n## 2026-12-31 — And another\n`]] as const) {
      expect(checkLearnings({ learnings: FRONT, learningFiles: { [name]: body } }), name).toHaveLength(1)
    }
  })

  it('runs as part of the pull request\'s checks, and passes what is in the repository', () => {
    expect(checkPullRequest({ body: '', files: ['docs/learnings.md'], draft: true, learnings: `${FRONT}\n## Appended\n`, learningFiles: {} })).toHaveLength(1)
    expect(checkLearnings({ learnings: read('docs/learnings.md'), learningFiles: files() })).toEqual([])
  })
})

describe('the move out of one file', () => {
  const old = `${FRONT.split('## How')[0]}## Setup and CI\n\n| a | b |\n|---|---|\n| one | two |\n## A month's end fell on a check (31 Dec 2026, #1308, #1309)\n\nText.\n\n## How${FRONT.split('## How')[1]}`

  it('keeps the front page and gives each entry its date and title, losing no line', () => {
    const { front, entries } = splitLearnings(old, () => '2026-11-28')
    expect([...front.matchAll(/^## (.+)$/gm)].map(m => m[1])).toEqual([...FRONT_HEADINGS, 'not a heading'])
    expect(entries.map(e => e.name)).toEqual(['2026-11-28-setup-and-ci.md', '2026-12-31-a-months-end-fell-on-a-check.md'])
    expect(entries[1]!.text).toBe('## 2026-12-31 — A month\'s end fell on a check (#1308, #1309)\n\nText.\n')
    const kept = [front, ...entries.map(e => e.text)].join('\n')
    for (const line of old.split('\n').filter(l => l.trim() && !l.startsWith('## '))) expect(kept).toContain(line)
  })

  it('files only what is new from a branch that still holds the whole old file', () => {
    const filed = Object.fromEntries(splitLearnings(old, () => '2026-11-28').entries.map(e => [e.name, e.text]))
    const branch = old.replace('| one | two |', '| one | two |\n| three | four |').replace('## How', '## A new trap (31 Dec 2026, #9)\n\nIts story.\n\n## How')
    const { entries } = splitLearnings(branch, () => '2026-11-28', filed)
    expect(entries.map(e => e.name)).toEqual(['2026-11-28-setup-and-ci-2.md', '2026-12-31-a-new-trap.md'])
    // a row added to an old section keeps its table's head, and nothing already filed comes with it
    expect(entries[0]!.text).toBe('## 2026-11-28 — Setup and CI\n\n| a | b |\n|---|---|\n| three | four |\n')
  })

  it('moves nothing the second time', () => {
    expect(splitLearnings(splitLearnings(old, () => '2026-11-28').front, () => '2026-11-28').entries).toEqual([])
    expect(splitLearnings(read('docs/learnings.md'), () => '2026-11-28').entries).toEqual([])
  })

  it('names two entries with one title apart', () => {
    expect([entryFile('2026-12-31', 'Twice', []), entryFile('2026-12-31', 'Twice', ['2026-12-31-twice.md'])]).toEqual(['2026-12-31-twice.md', '2026-12-31-twice-2.md'])
  })

  it('makes the index from the files, newest first, and finds one by its words', () => {
    const list = { '2026-11-28-a.md': '## 2026-11-28 — Alpha\n\nrefunds\n', '2026-12-31-b.md': '## 2026-12-31 — Beta\n\ndates\n' }
    expect(index(list)).toEqual(['2026-12-31  Beta  docs/learnings/2026-12-31-b.md', '2026-11-28  Alpha  docs/learnings/2026-11-28-a.md'])
    expect(index(list, ['Refunds'])).toEqual(['2026-11-28  Alpha  docs/learnings/2026-11-28-a.md'])
  })
})

describe('two chats, each with a new entry', () => {
  /** A repository with two branches off one commit; true when git merges them by itself */
  function merges (base: Record<string, string>, one: Record<string, string>, two: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), 'learnings-'))
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })
    const commit = (files: Record<string, string>) => {
      for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text) }
      git('add', '-A'); git('commit', '-qm', 'x')
    }
    try {
      git('init', '-q'); git('checkout', '-qb', 'base'); commit(base)
      git('checkout', '-qb', 'one'); commit(one)
      git('checkout', '-q', 'base'); git('checkout', '-qb', 'two'); commit(two)
      return spawnSync('git', ['merge-tree', '--write-tree', 'one', 'two'], { cwd: dir }).status === 0
    }
    finally { rmSync(dir, { recursive: true, force: true }) }
  }

  it('clash when both append to one file, newest last', () => {
    const base = { 'docs/learnings.md': FRONT }
    expect(merges(base, { 'docs/learnings.md': `${FRONT}\n## One\n` }, { 'docs/learnings.md': `${FRONT}\n## Two\n` })).toBe(false)
  })

  it('merge by themselves with a file each', () => {
    const base = { 'docs/learnings.md': FRONT, 'docs/learnings/2026-11-28-a.md': ENTRY }
    expect(merges(base, { 'docs/learnings/2026-12-31-one.md': ENTRY }, { 'docs/learnings/2026-12-31-two.md': ENTRY })).toBe(true)
  })
})
