import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { JOURNAL, lateEntries, outOfOrder, wrongParents } from '../../../scripts/migration-journal-guard.mjs'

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

/**
 * #1133: drizzle-kit takes the highest-numbered snapshot file as the parent of the next
 * migration. With 0131 merged before 0129, the next one was diffed against 0131's snapshot
 * alone and would have made 0129's tables a second time. The guard read only `when`.
 */
describe('a new migration follows the one before it (#1133)', () => {
  const snap = (id: string, prevId: string) => ({ id, prevId })
  const snaps = (more: Record<string, unknown>) => (tag: string) => ({ '0001_x': snap('a', '0'), '0002_x': snap('b', 'a'), '0003_x': snap('c', 'b'), ...more })[tag] ?? null

  it('passes a new snapshot whose parent is the entry before it', () => {
    const head = { entries: [...base.entries, entry(4, 4000)] }
    expect(wrongParents(base, head, snaps({ '0004_x': snap('d', 'c') }))).toEqual([])
  })
  it('fails one made on an older snapshot than the entry before it', () => {
    const head = { entries: [...base.entries, entry(4, 4000)] }
    expect(wrongParents(base, head, snaps({ '0004_x': snap('d', 'b') }))).toEqual([{ tag: '0004_x', parent: '0002_x', before: '0003_x' }])
  })
  it('judges the 27 December case: 0133 made on 0131, while 0129 is the entry before it in time', () => {
    const e = (tag: string, when: number) => ({ ...entry(1, when), tag })
    const b = { entries: [e('0127_base', 1000)] }
    const head = { entries: [...b.entries, e('0131_orders', 2000), e('0129_vehicles', 3000), e('0133_organisers', 4000)] }
    const by: Record<string, unknown> = { '0127_base': snap('base', '0'), '0131_orders': snap('orders', 'base'), '0129_vehicles': snap('vehicles', 'orders'), '0133_organisers': snap('organisers', 'orders') }
    expect(wrongParents(b, head, (tag: string) => by[tag] ?? null)).toEqual([{ tag: '0133_organisers', parent: '0131_orders', before: '0129_vehicles' }])
    expect(outOfOrder(b, head)).toEqual([{ tag: '0129_vehicles', before: '0131_orders' }])
  })
  it('counts what the base branch has gained since: the parent must be its newest', () => {
    const newerBase = { entries: [...base.entries, entry(4, 4000)] }
    const head = { entries: [...base.entries, { ...entry(5, 5000), tag: '0005_mine' }] }
    expect(wrongParents(newerBase, head, snaps({ '0004_x': snap('d', 'c'), '0005_mine': snap('e', 'c') }))).toEqual([{ tag: '0005_mine', parent: '0003_x', before: '0004_x' }])
  })
  it('fails a new migration with no snapshot: the next one would be made on the wrong parent', () => {
    const head = { entries: [...base.entries, entry(4, 4000)] }
    expect(wrongParents(base, head, snaps({}))).toEqual([{ tag: '0004_x', parent: null, before: '0003_x' }])
  })
  it('fails a number that is not above the one before it, and one used twice', () => {
    expect(outOfOrder(base, { entries: [...base.entries, entry(5, 4000), { ...entry(4, 5000), tag: '0004_y' }] })).toEqual([{ tag: '0004_y', before: '0005_x' }])
    expect(outOfOrder(base, { entries: [...base.entries, { ...entry(3, 4000), tag: '0003_y' }] })).toEqual([{ tag: '0003_y', before: '0003_x' }])
  })
  it('leaves alone what is already on the base branch, where a few numbers ran out of order', () => {
    const journal = JSON.parse(readFileSync(join(root, JOURNAL), 'utf8'))
    expect(outOfOrder(journal, journal)).toEqual([])
    expect(wrongParents(journal, journal, () => null)).toEqual([])
    expect(outOfOrder(null, journal).length).toBeGreaterThan(0)
  })
  it('lets a release bring develop\'s entries to master as they are, and still judges a hotfix\'s own', () => {
    const journal = JSON.parse(readFileSync(join(root, JOURNAL), 'utf8'))
    const master = { entries: journal.entries.filter((e: { when: number }) => e.when < journal.entries.find((x: { tag: string }) => x.tag.startsWith('0118_')).when) }
    expect(outOfOrder(master, journal).length).toBeGreaterThan(0)
    expect(outOfOrder(master, journal, journal)).toEqual([])
    expect(wrongParents(master, journal, () => null, journal)).toEqual([])
    const hotfix = { entries: [...base.entries, { ...entry(2, 4000), tag: '0002_hotfix' }] }
    expect(outOfOrder(base, hotfix, base)).toEqual([{ tag: '0002_hotfix', before: '0003_x' }])
  })
  it('passes the newest migration in the repository, read from its files', () => {
    const journal = JSON.parse(readFileSync(join(root, JOURNAL), 'utf8'))
    const before = { entries: journal.entries.slice(0, -1) }
    const read = (tag: string) => JSON.parse(readFileSync(join(root, `supabase/migrations/meta/${tag.slice(0, 4)}_snapshot.json`), 'utf8'))
    expect(wrongParents(before, journal, read)).toEqual([])
    expect(outOfOrder(before, journal)).toEqual([])
  })
})
