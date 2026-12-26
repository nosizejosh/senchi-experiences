/**
 * What's new (#333, D93): docs/unreleased/ (D379) and docs/releases.md read the
 * way the app reads them. Behaviour is tested on a fixture, so it holds
 * after any release; the real files are checked only for shape.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseReleases, releaseDate, releasesFor } from '../../../layers/manual/server/lib/releases'
import { foldUnreleased } from '../../../layers/shared/shared/utils/unreleased'
import type { Audience } from '../../../layers/manual/server/lib/manualDoc'

const docs = join(__dirname, '../../../docs')
const read = (f: string) => readFileSync(join(docs, f), 'utf8')
/** Everything not released yet, as the app folds it (D379) */
const notes = foldUnreleased(existsSync(join(docs, 'unreleased.md')) ? read('unreleased.md') : '', readdirSync(join(docs, 'unreleased')).map(file => ({ file, md: read(`unreleased/${file}`) })))

const fixture = parseReleases(`# Unreleased

Rules for writing, never shown.

## Unreleased

**Retest**
- [Senchi test plan: guest booking](https://claude.ai/artifact/abc): E, F

**Help** <!-- for: everyone -->
- Help in the app <img src=x onerror=alert(1)>

**For testers** <!-- for: tester -->
- Your pages

**For hosts** <!-- for: host -->
- See [the guide](../paystack-test-guide.md)

**Platform**
- Reconciliation

## 0.1.0 — 29 Nov 2026 — Slice 0 foundation

A paragraph about payouts.

**Platform**
- Nuxt 4
`)
const forWho = (...who: Audience[]) => releasesFor(fixture, new Set(who))

describe('What\'s new from the release notes (#333, D93)', () => {
  it('reads Unreleased, then each release with its date and name', () => {
    expect(fixture.map(r => [r.version, r.unreleased, r.date, r.name])).toEqual([['Unreleased', true, null, ''], ['0.1.0', false, '2026-11-29', 'Slice 0 foundation']])
    expect(fixture[0]!.groups.map(g => [g.label, g.audience.join()])).toEqual([['Help', 'tester,host,partner,sys-admin'], ['For testers', 'tester'], ['For hosts', 'host'], ['Platform', 'sys-admin']])
  })

  it('a sys-admin sees everything, intros included', () => {
    const all = forWho('sys-admin')
    expect(all.map(r => r.groups.length)).toEqual([4, 1])
    expect(all[1]!.intro).toContain('payouts')
  })

  it('a host sees their groups only: no Retest, no platform notes, no intros', () => {
    const host = forWho('host')
    expect(host.map(r => r.version)).toEqual(['Unreleased'])
    expect(host[0]!.groups.map(g => g.label)).toEqual(['Help', 'For hosts'])
    expect(host[0]!.retest).toBeNull()
    expect(host[0]!.intro).toBe('')
  })

  it('a tester sees Retest first, linked to the plan', () => {
    const [top] = forWho('tester')
    expect(top!.groups.map(g => g.label)).toEqual(['Help', 'For testers'])
    expect(top!.retest?.html).toBe('<ul>\n<li><a href="https://claude.ai/artifact/abc" target="_blank" rel="noopener">Senchi test plan: guest booking</a>: E, F</li>\n</ul>')
  })

  it('someone with no role sees nothing', () => {
    expect(releasesFor(fixture, new Set())).toEqual([])
  })

  it('raw HTML is text, comments never show, repository links are words', () => {
    const html = fixture[0]!.groups.map(g => g.html).join('')
    expect(html).not.toMatch(/<img|<!--/)
    expect(html).toContain('&lt;img')
    expect(html).toContain('<span>the guide</span>')
  })

  it('reads dates as written in the headings', () => {
    expect(releaseDate('29 Nov 2026')).toBe('2026-11-29')
    expect(releaseDate('3 January 2027')).toBe('2027-01-03')
    expect(releaseDate('soon')).toBeNull()
  })
})

describe('the real files keep their shape (D93)', () => {
  const unreleased = parseReleases(notes)
  const released = parseReleases(read('releases.md'))

  it('what is not released is one section, Unreleased; releases.md has none', () => {
    expect(unreleased.map(r => r.version)).toEqual(['Unreleased'])
    expect(released.some(r => r.unreleased)).toBe(false)
  })

  it('docs/unreleased.md is gone once a release after 0.7.0 has folded it (D379)', () => {
    const { version } = JSON.parse(readFileSync(join(docs, '../package.json'), 'utf8')) as { version: string }
    if (version !== '0.7.0') expect(existsSync(join(docs, 'unreleased.md')), 'node scripts/fold-unreleased.mjs removes it; new lines go in docs/unreleased/').toBe(false)
  })

  it('every release has a version and a date', () => {
    for (const r of released) {
      expect(r.version, r.version).toMatch(/^\d+\.\d+\.\d+$/)
      expect(r.date, r.version).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })

  it('every reader comment names known readers', () => {
    for (const [f, md] of [['unreleased', notes], ['releases.md', read('releases.md')]] as const) {
      for (const m of md.matchAll(/^\*\*.+\*\*\s*<!--\s*for:\s*([^>]*?)\s*-->\s*$/gm)) {
        for (const a of m[1]!.split(',').map(s => s.trim())) expect(['everyone', 'tester', 'host', 'partner', 'sys-admin'], `${f}: ${a}`).toContain(a)
      }
    }
  })

  it('every Retest line names its plan: its file in docs/test-plans (D159), or a Claude Doc before #484', () => {
    for (const [f, md] of [['unreleased', notes], ['releases.md', read('releases.md')]] as const) {
      const lines = md.split('\n')
      lines.forEach((line, i) => {
        if (!/^\*\*Retest\*\*/.test(line)) return
        for (const l of lines.slice(i + 1)) {
          if (!/^\s*[-*]\s/.test(l)) break
          expect(l, f).toMatch(/^- \[Senchi test plan: [^\]]+\]\((test-plans\/[a-z0-9-]+\.md|https:\/\/claude\.ai\/artifact\/\w+)\): \S/)
        }
      })
    }
    // In the app a file's link shows as the plan's name in words (D91)
    for (const r of unreleased.filter(r => r.retest)) expect(r.retest!.html).not.toContain('test-plans/')
  })
})
