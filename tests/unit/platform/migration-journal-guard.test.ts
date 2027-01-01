import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { chainOnto, chainProblems, JOURNAL, lateEntries, snapshotFile } from '../../../scripts/migration-journal-guard.mjs'

/**
 * #770, D345: drizzle runs only the migrations whose journal `when` is later than
 * the last one a database ran, so a migration made earlier but merged later is
 * skipped on staging and production without a sound. The guard fails a pull request
 * whose new journal entry's `when` isn't later than every `when` on the base branch.
 */
const root = join(import.meta.dirname, '../../..')
const entry = (n: number, when: number) => ({ idx: n, version: '7', when, tag: `${String(n).padStart(4, '0')}_x`, breakpoints: true })
const base = { entries: [entry(1, 1000), entry(2, 2000), entry(3, 3000)] }

describe('migration journal guard (#770)', () => {
  it('passes a pull request that adds nothing to the journal', () => {
    expect(lateEntries(base, base)).toEqual([])
  })
  it('passes a new entry later than every one on the base', () => {
    expect(lateEntries(base, { entries: [...base.entries, entry(4, 3001)] })).toEqual([])
  })
  it('fails a new entry made before the base\'s latest, though its number is next (0104 after 0106)', () => {
    const head = { entries: [...base.entries, entry(4, 2500)] }
    expect(lateEntries(base, head)).toEqual([{ tag: '0004_x', when: 2500, latest: 3000 }])
  })
  it('fails a new entry with the same time as the latest: drizzle needs it later', () => {
    expect(lateEntries(base, { entries: [...base.entries, entry(4, 3000)] }).map((e: { tag: string }) => e.tag)).toEqual(['0004_x'])
  })
  it('judges each new entry, and leaves the ones the base already has alone', () => {
    const head = { entries: [...base.entries, entry(4, 4000), entry(5, 100)] }
    expect(lateEntries(base, head).map((e: { tag: string }) => e.tag)).toEqual(['0005_x'])
  })
  it('compares with the base branch\'s latest even when the base has a later one than this branch knew', () => {
    const newerBase = { entries: [...base.entries, entry(4, 5000)] }
    const head = { entries: [...base.entries, { ...entry(4, 4000), tag: '0004_mine' }] }
    expect(lateEntries(newerBase, head)).toEqual([{ tag: '0004_mine', when: 4000, latest: 5000 }])
  })
  it('treats a base with no journal as empty', () => {
    expect(lateEntries(null, base)).toEqual([])
  })
  it('passes today\'s journal against itself and has its entries in time order', () => {
    const journal = JSON.parse(readFileSync(join(root, JOURNAL), 'utf8'))
    expect(lateEntries(journal, journal)).toEqual([])
    const whens: number[] = journal.entries.map((e: { when: number }) => e.when)
    expect(whens.every((w, i) => i === 0 || w > whens[i - 1]!)).toBe(true)
  })
  it('runs in the guards, against the base branch as it is now', () => {
    const yml = readFileSync(join(root, '.github/actions/guards/action.yml'), 'utf8')
    expect(yml).toContain('node scripts/migration-journal-guard.mjs "origin/$BASE_REF" "$HEAD_SHA"')
    for (const f of ['ci.yml', 'docs-guard.yml']) expect(readFileSync(join(root, '.github/workflows', f), 'utf8'), f).toContain('fetch-depth: 0')
  })
})

/**
 * #1133, D424: drizzle-kit makes the next migration from the highest-numbered
 * snapshot, so the numbers must follow the journal and each snapshot must come
 * from the one before it, or a later `db:generate` makes tables again.
 */
describe('a new migration\'s number and parent (#1133)', () => {
  type Snap = { id: string, prevId: string }
  /** A journal whose snapshots each come from the one before, unless `own` says otherwise */
  const chain = (tags: string[], own: Record<string, Snap | null> = {}) => {
    const snaps: Record<string, Snap | null> = Object.fromEntries(tags.map((t, i) => [t, { id: t, prevId: tags[i - 1] ?? 'none' }]))
    return { journal: { entries: tags.map((tag, i) => ({ ...entry(Number(tag.slice(0, 4)), 1000 * (i + 1)), tag })) }, of: (t: string) => ({ ...snaps, ...own })[t] ?? null }
  }
  const develop = chain(['0145_a', '0146_b']).journal
  const problems = (tags: string[], own?: Record<string, Snap | null>, from = develop) => {
    const { journal, of } = chain(tags, own)
    return chainProblems(from, journal, of).map((p: { tag: string, why: string }) => `${p.tag} ${p.why}`)
  }

  it('passes new entries that carry on from the base, with a gap for a number never used', () => {
    expect(problems(['0145_a', '0146_b'])).toEqual([])
    expect(problems(['0145_a', '0146_b', '0147_c', '0150_d'])).toEqual([])
  })
  it('fails a lower number after a higher one, with the right parent and time (#1158: 0132 after 0146)', () => {
    expect(problems(['0145_a', '0146_b', '0132_c'])).toEqual(['0132_c comes after 0146_b in the journal, so its number must be higher'])
    // The same number twice: drizzle-kit would keep one snapshot for both
    expect(problems(['0145_a', '0146_b', '0146_c'])).toEqual(['0146_c comes after 0146_b in the journal, so its number must be higher'])
  })
  it('fails a snapshot made from another parent, though its number is next (27 December)', () => {
    expect(problems(['0145_a', '0146_b', '0147_c'], { '0147_c': { id: 'c', prevId: '0145_a' } })).toEqual(['0147_c was made from another parent: its snapshot\'s prevId is 0145_a, and 0146_b, just before it in the journal, is 0146_b'])
  })
  it('judges each new entry against the one before it, new or not', () => {
    expect(problems(['0145_a', '0146_b', '0147_c', '0148_d'], { '0148_d': { id: 'd', prevId: '0146_b' } })[0]).toMatch(/^0148_d was made from another parent/)
  })
  it('fails one put before an entry the base has, one with no snapshot, and a journal without the base\'s latest', () => {
    expect(problems(['0145_a', '0147_c', '0146_b'])[0]).toMatch(/^0147_c comes before 0146_b/)
    expect(problems(['0145_a', '0146_b', '0147_c'], { '0147_c': null })[0]).toMatch(/^0147_c has no .*0147_snapshot\.json/)
    expect(problems(['0145_a', '0147_c'])).toEqual(['0146_b is on the base branch and not in this journal: merge the base branch first'])
  })
  it('leaves what the base already has alone, and looks past an old entry with no snapshot', () => {
    const old = chain(['0002_a', '0001_b']).journal
    expect(problems(['0002_a', '0001_b'], {}, old)).toEqual([])
    expect(problems(['0145_a', '0146_b', '0147_c'], { '0146_b': null, '0147_c': { id: 'c', prevId: '0145_a' } })).toEqual([])
  })
  it('fails one whose idx isn\'t its number: drizzle-kit names the next file from the last idx, over one that is there', () => {
    const { journal, of } = chain(['0145_a', '0146_b', '0154_c'])
    journal.entries[2]!.idx = 149
    expect(chainProblems(develop, journal, of).map((p: { why: string }) => p.why)).toEqual(['has idx 149, which must be its number, 154: drizzle-kit names the next migration from it'])
  })
  it('a release brings what develop has already checked, so its order is held to develop, not to master', () => {
    expect(chainOnto('release/0.9.0', 'origin/master')).toBe('origin/develop')
    expect(chainOnto('hotfix/0.9.1', 'origin/master')).toBe('origin/master')
    expect(chainOnto('feature/1-x', 'origin/develop')).toBe('origin/develop')
    expect(chainOnto(undefined, 'origin/develop')).toBe('origin/develop')
    expect(readFileSync(join(root, '.github/actions/guards/action.yml'), 'utf8')).toContain('"origin/$BASE_REF" "$HEAD_SHA" "$HEAD_REF"')
  })
  it('names the snapshot as drizzle-kit does', () => {
    expect(snapshotFile('0146_scout_packs')).toBe('supabase/migrations/meta/0146_snapshot.json')
  })
})
