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

  it('files only what a branch added, and never a second copy of an old entry', () => {
    const moved = splitLearnings(old, () => '2026-11-28')
    const filed = Object.fromEntries(moved.entries.map(e => [e.name, e.text]))
    const withNew = old.replace('## How', '## A new trap (31 Dec 2026, #9)\n\nIts story.\n\n## How')
    // develop has since put the old entry right: the branch's untouched copy of it is stale, not new
    filed['2026-11-28-setup-and-ci.md'] = filed['2026-11-28-setup-and-ci.md']!.replace('two', 'three')
    const { entries, left } = splitLearnings(withNew, () => '2026-11-28', { base: old, filed })
    expect(entries.map(e => e.name)).toEqual(['2026-12-31-a-new-trap.md'])
    expect(left).toEqual([])
  })

  it('leaves a section the branch changed where it is, whole, for a person to move', () => {
    const filed = Object.fromEntries(splitLearnings(old, () => '2026-11-28').entries.map(e => [e.name, e.text]))
    const withRow = old.replace('| one | two |', '| one | two |\n| three | four |')
    for (const base of [old, '']) {
      const { entries, left, front } = splitLearnings(withRow, () => '2026-11-28', { base, filed })
      expect(entries).toEqual([])
      expect(left).toEqual([{ heading: 'Setup and CI', file: '2026-11-28-setup-and-ci.md' }])
      expect(front).toContain('## Setup and CI\n\n| a | b |\n|---|---|\n| one | two |\n| three | four |')
      // and the docs guard holds the pull request until it is moved
      expect(checkLearnings({ learnings: front, learningFiles: filed })).not.toEqual([])
    }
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

describe('a branch cut before the move, merging develop', () => {
  it('gets develop\'s front page and its own new entry, with one command', () => {
    const dir = mkdtempSync(join(tmpdir(), 'learnings-move-'))
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })
    const put = (f: string, text: string) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text) }
    const commit = () => { git('add', '-A'); git('commit', '-qm', 'x') }
    try {
      for (const f of ['learnings.mjs', 'pr-guard.mjs']) put(`scripts/${f}`, read(`scripts/${f}`))
      const before = `${FRONT.split('## How')[0]}## Setup and CI\n\nOld.\n\n## How${FRONT.split('## How')[1]}`
      put('docs/learnings.md', before)
      git('init', '-q'); git('checkout', '-qb', 'develop'); commit()
      git('checkout', '-qb', 'branch')
      put('docs/learnings.md', before.replace('## How', '## Mine (31 Dec 2026)\n\nStory.\n\n## How')); commit()
      git('checkout', '-q', 'develop')
      const moved = splitLearnings(before, () => '2026-11-28')
      put('docs/learnings.md', moved.front.replace('Read this.', 'The new front page.'))
      for (const e of moved.entries) put(`docs/learnings/${e.name}`, e.text)
      commit()
      git('checkout', '-q', 'branch')
      // the merge needs a name of its own too (CI has none), and must stop on the clash, not on anything else
      expect(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'merge', '-q', '--no-edit', 'develop'], { cwd: dir }).status).not.toBe(0)
      expect(git('diff', '--name-only', '--diff-filter=U').trim()).toBe('docs/learnings.md')
      execFileSync('node', ['scripts/learnings.mjs', '--move'], { cwd: dir })
      expect(readdirSync(join(dir, 'docs/learnings')).sort()).toEqual(['2026-11-28-setup-and-ci.md', '2026-12-31-mine.md'])
      const front = readFileSync(join(dir, 'docs/learnings.md'), 'utf8')
      expect(front).toContain('The new front page.')
      expect(front).not.toContain('## Mine')
    }
    finally { rmSync(dir, { recursive: true, force: true }) }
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
