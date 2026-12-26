/**
 * What's new, one file per pull request (#799, D379): docs/unreleased/ folded
 * into one section, the way the app, the Test Lab and the release read it.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseReleases } from '../../../layers/manual/server/lib/releases'
import { foldUnreleased, unreleasedNotes } from '../../../layers/shared/shared/utils/unreleased'

const kept = `# Unreleased, before D379

Never shown.

## Unreleased

**Reports** <!-- for: host -->
- A column

**Retest** <!-- for: tester -->
- [Senchi test plan: payouts](test-plans/payouts.md): H (new)
`
const profile = `**Your profile** <!-- for: everyone -->
- Change your email (#711)

**Retest** <!-- for: tester -->
- [Senchi test plan: back office](test-plans/back-office.md): R (R4 new)
- [Senchi test plan: payouts](test-plans/payouts.md): A
`
const reports = `**Reports** <!-- for: host -->
- Another column

**Reports**
- For sys-admins only

**Retest**
- [Senchi test plan: back office](test-plans/back-office.md): R (R4 new)
- [Senchi test plan: back office](test-plans/back-office.md): S
`

describe('entries folded into one Unreleased (#799, D379)', () => {
  const md = foldUnreleased(kept, [{ file: '1200-reports.md', md: reports }, { file: '711-profile.md', md: profile }, { file: 'README.md', md: '**Not an entry**\n- no' }])

  it('keeps the old file\'s groups first, then the entries by issue number, never the README or what is above a group', () => {
    expect(md).toBe(`## Unreleased

**Reports** <!-- for: host -->
- A column
- Another column

**Your profile** <!-- for: everyone -->
- Change your email (#711)

**Reports**
- For sys-admins only

**Retest** <!-- for: tester -->
- [Senchi test plan: payouts](test-plans/payouts.md): H (new); A
- [Senchi test plan: back office](test-plans/back-office.md): R (R4 new); S
`)
  })

  it('reads as one release in the app, with every group\'s own readers and one list to test again', () => {
    const [r, ...rest] = parseReleases(md)
    expect(rest).toEqual([])
    expect(r!.unreleased).toBe(true)
    expect(r!.groups.map(g => [g.label, g.audience.join()])).toEqual([['Reports', 'host'], ['Your profile', 'tester,host,partner,sys-admin'], ['Reports', 'sys-admin']])
    expect(r!.retest!.html.match(/<li>/g)).toHaveLength(2)
  })

  it('is empty, and shows nothing, with nothing to fold', () => {
    expect(foldUnreleased('', [])).toBe('## Unreleased\n')
    expect(parseReleases(foldUnreleased('', []))[0]!.groups).toEqual([])
  })

  it('reads the server\'s copy of docs/', async () => {
    const files: Record<string, string> = { 'unreleased.md': kept, 'unreleased:711-profile.md': profile, 'unreleased:README.md': '**No**\n- no', 'releases.md': '## 0.1.0' }
    const store = { getKeys: async () => Object.keys(files), getItem: async (k: string) => files[k] ?? null }
    expect(await unreleasedNotes(store)).toBe(foldUnreleased(kept, [{ file: '711-profile.md', md: profile }]))
  })
})

describe('the release folds them (scripts/fold-unreleased.mjs)', () => {
  const root = join(__dirname, '../../..')
  const make = () => {
    const docs = mkdtempSync(join(tmpdir(), 'docs-'))
    mkdirSync(join(docs, 'unreleased'))
    cpSync(join(root, 'docs/unreleased/README.md'), join(docs, 'unreleased/README.md'))
    writeFileSync(join(docs, 'unreleased/711-profile.md'), profile)
    writeFileSync(join(docs, 'unreleased.md'), kept)
    writeFileSync(join(docs, 'releases.md'), '# Releases\n\nNewest first.\n\n## 0.7.0 — 24 Dec 2026 — Before\n\n**Platform**\n- Old\n')
    return docs
  }
  const run = (docs: string, ...args: string[]) => execFileSync('node', [join(root, 'scripts/fold-unreleased.mjs'), ...args], { env: { ...process.env, DOCS_DIR: docs }, encoding: 'utf8', stdio: 'pipe' })

  it('shows the section and changes nothing without a heading', () => {
    const docs = make()
    expect(run(docs)).toContain('- Change your email (#711)')
    expect(existsSync(join(docs, 'unreleased/711-profile.md'))).toBe(true)
    expect(readFileSync(join(docs, 'releases.md'), 'utf8')).not.toContain('#711')
  })

  it('writes it above the last release, and leaves only the README', () => {
    const docs = make()
    run(docs, '0.8.0 — 4 Jan 2027 — Two weeks')
    const releases = parseReleases(readFileSync(join(docs, 'releases.md'), 'utf8'))
    expect(releases.map(r => [r.version, r.date, r.name])).toEqual([['0.8.0', '2027-01-04', 'Two weeks'], ['0.7.0', '2026-12-24', 'Before']])
    expect(releases[0]!.groups.map(g => g.label)).toEqual(['Reports', 'Your profile'])
    expect(readdirSync(join(docs, 'unreleased'))).toEqual(['README.md'])
    expect(existsSync(join(docs, 'unreleased.md'))).toBe(false)
  })

  it('refuses a heading the app can\'t read, or a version already there, and keeps the entries', () => {
    const docs = make()
    for (const h of ['0.8.0', '0.8.0 - 4 Jan 2027 - Hyphens', '0.7.0 — 4 Jan 2027 — Again']) expect(() => run(docs, h), h).toThrow()
    expect(existsSync(join(docs, 'unreleased/711-profile.md'))).toBe(true)
  })
})
