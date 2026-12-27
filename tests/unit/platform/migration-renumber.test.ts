import { describe, expect, it } from 'vitest'
import { plan, saysNumber } from '../../../scripts/migration-renumber.mjs'

/** #1133: the chain gives each migration the number its place in the merge order asks for */
const entry = (tag: string, idx: number) => ({ idx, version: '7', when: idx * 1000, tag, breakpoints: true })
const journal = { version: '7', dialect: 'postgresql', entries: [entry('0127_base', 127), entry('0133_organisers', 133)] }
const there = (...more: string[]) => (f: string) => ['supabase/migrations/0133_organisers.sql', 'supabase/migrations/meta/0133_snapshot.json', ...more].includes(f)

describe('migration-renumber (#1133)', () => {
  it('renames the sql and the snapshot, and rewrites the journal\'s tag and idx, nothing else', () => {
    const p = plan(journal, '0133_organisers', '128', { exists: there() })
    expect(p.files).toEqual([
      ['supabase/migrations/0133_organisers.sql', 'supabase/migrations/0128_organisers.sql'],
      ['supabase/migrations/meta/0133_snapshot.json', 'supabase/migrations/meta/0128_snapshot.json']
    ])
    expect(p.journal!.entries).toEqual([journal.entries[0], { ...entry('0133_organisers', 133), idx: 128, tag: '0128_organisers' }])
  })
  it('refuses a number in use, one already on develop, a tag it doesn\'t know and a word', () => {
    const no = (tag: string, n: string, more = {}) => plan(journal, tag, n, { exists: there(), ...more }).error
    expect(no('0133_organisers', '127')).toContain('0127_base')
    expect(no('0133_organisers', '128', { merged: ['0133_organisers'] })).toContain('already on develop')
    expect(no('0140_other', '128')).toContain('isn\'t in the journal')
    expect(no('0133_organisers', 'next')).toContain('isn\'t a migration number')
    expect(no('0133_organisers', '133')).toContain('already has that number')
  })
  it('never writes over a snapshot that is already there', () => {
    expect(plan(journal, '0133_organisers', '128', { exists: there('supabase/migrations/meta/0128_snapshot.json') }).error).toContain('already there')
  })
  it('finds the number in words, not inside another number', () => {
    expect(saysNumber('docs/code/70-organisers.md:12:Migration 0133 adds', '0133_organisers')).toBe(true)
    expect(saysNumber('docs/x.md:3:0133_organisers.sql', '0133_organisers')).toBe(true)
    expect(saysNumber('docs/x.md:3:call 0201330000', '0133_organisers')).toBe(false)
    expect(saysNumber('docs/x.md:0133:nothing here', '0133_organisers')).toBe(false)
  })
})
