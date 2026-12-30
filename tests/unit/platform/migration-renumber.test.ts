import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mentions, renumber } from '../../../scripts/migration-renumber.mjs'

/** #1133, D424: a migration's number is changed in every place that holds it, or in none */
const dir = 'supabase/migrations'
let root: string
const files = () => [...readdirSync(join(root, dir)), ...readdirSync(join(root, dir, 'meta'))].filter(f => f !== 'meta').sort()
const journal = () => readFileSync(join(root, dir, 'meta/_journal.json'), 'utf8')

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renumber-'))
  mkdirSync(join(root, dir, 'meta'), { recursive: true })
  mkdirSync(join(root, 'docs'))
  const tags = ['0146_scout_packs', '0147_measures', '0149_approvals']
  for (const t of tags) {
    writeFileSync(join(root, dir, `${t}.sql`), `-- ${t}`)
    writeFileSync(join(root, dir, `meta/${t.slice(0, 4)}_snapshot.json`), JSON.stringify({ id: t }))
  }
  writeFileSync(join(root, dir, 'meta/_journal.json'), JSON.stringify({ entries: tags.map((tag, i) => ({ idx: Number(tag.slice(0, 4)), when: i + 1, tag })) }, null, 2))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('renumbering a migration (#1133)', () => {
  it('moves the sql and the snapshot and changes the journal\'s tag and idx, which the next number comes from', () => {
    const before = journal()
    expect(renumber(root, '0149_approvals', '0151')).toBe('0151_approvals')
    expect(files()).toEqual(['0146_scout_packs.sql', '0146_snapshot.json', '0147_measures.sql', '0147_snapshot.json', '0151_approvals.sql', '0151_snapshot.json', '_journal.json'])
    expect(journal()).toBe(before.replace('0149_approvals', '0151_approvals').replace('"idx": 149', '"idx": 151'))
    expect(JSON.parse(readFileSync(join(root, dir, 'meta/0151_snapshot.json'), 'utf8'))).toEqual({ id: '0149_approvals' })
  })
  it('refuses, changing nothing, a number in use, a tag that isn\'t there or a number that isn\'t one', () => {
    const [had, was] = [files(), journal()]
    expect(() => renumber(root, '0149_approvals', '0147')).toThrow(/0147 is 0147_measures's/)
    expect(() => renumber(root, '0150_nothing', '0151')).toThrow(/isn't in the journal/)
    expect(() => renumber(root, '0149_approvals', '151')).toThrow(/four digits/)
    rmSync(join(root, dir, 'meta/0149_snapshot.json'))
    expect(() => renumber(root, '0149_approvals', '0151')).toThrow(/There is no .*0149_snapshot/)
    expect(files()).toEqual(had.filter(f => f !== '0149_snapshot.json'))
    expect(journal()).toBe(was)
  })
  it('lists the lines that say the old number, not longer numbers or the migrations themselves', () => {
    writeFileSync(join(root, 'docs/a.md'), 'migration 0149 adds it\n`0149_approvals.sql`\n#10149 and 01490\n0149x')
    const git = (...a: string[]) => execFileSync('git', a, { cwd: root, stdio: 'ignore' })
    git('init', '-q')
    git('add', '-A')
    expect(mentions(root, '0149_approvals')).toEqual(['docs/a.md:1:migration 0149 adds it', 'docs/a.md:2:`0149_approvals.sql`'])
  })
})
