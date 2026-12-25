import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain script
import { JOURNAL, lateEntries } from '../../../scripts/migration-journal-guard.mjs'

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
  it('runs in the migration guard workflow, against the base branch as it is now', () => {
    const yml = readFileSync(join(root, '.github/workflows/migration-guard.yml'), 'utf8')
    expect(yml).toContain('node scripts/migration-journal-guard.mjs "origin/$BASE_REF" "$HEAD_SHA"')
    expect(yml).toContain('fetch-depth: 0')
  })
})
