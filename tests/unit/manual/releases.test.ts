/**
 * What's new (#333, D93): docs/releases.md read the way the app reads it.
 * Groups without a reader are for sys-admins only; testers get Retest first;
 * hosts never see platform notes.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseReleases, releaseDate, releasesFor } from '../../../layers/manual/server/lib/releases'
import type { Audience } from '../../../layers/manual/server/lib/manualDoc'

const md = readFileSync(join(__dirname, '../../../docs/releases.md'), 'utf8')
const releases = parseReleases(md)
const forWho = (...who: Audience[]) => releasesFor(releases, new Set(who))

describe('docs/releases.md as What\'s new (#333, D93)', () => {
  it('reads every section, newest first, with Unreleased on top', () => {
    expect(releases[0]!.unreleased).toBe(true)
    const v010 = releases.find(r => r.version === '0.1.0')!
    expect(v010).toMatchObject({ date: '2026-11-29', name: 'Slice 0 foundation', unreleased: false })
    expect(v010.groups.map(g => g.label)).toEqual(['Platform', 'Payments', 'Security (D27)', 'Back office', 'Ways of working'])
    expect(v010.intro).toContain('The first tagged release')
  })

  it('every released section has a date', () => {
    for (const r of releases.filter(r => !r.unreleased)) expect(r.date, r.version).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('a group without readers is for sys-admins only', () => {
    expect(releases.flatMap(r => r.groups).filter(g => g.label === 'Payments').every(g => g.audience.join() === 'sys-admin')).toBe(true)
  })

  it('a sys-admin sees everything', () => {
    const all = forWho('sys-admin')
    expect(all.length).toBe(releases.length)
    expect(all[0]!.groups.map(g => g.label)).toContain('Platform')
  })

  it('a host sees the notes meant for them, never platform notes or Retest', () => {
    const host = forWho('host')
    expect(host.every(r => r.retest === null)).toBe(true)
    const labels = host.flatMap(r => r.groups.map(g => g.label))
    expect(labels).toContain('Help and What\'s new')
    expect(labels).not.toContain('Platform')
    expect(labels).not.toContain('Payments')
    expect(labels).not.toContain('For testers')
    // 0.1.0 has nothing for hosts, so it isn't listed at all
    expect(host.find(r => r.version === '0.1.0')).toBeUndefined()
  })

  it('a tester sees Retest, with each plan linked', () => {
    const [top] = forWho('tester')
    expect(top!.unreleased).toBe(true)
    expect(top!.retest?.html).toMatch(/<a href="https:\/\/claude\.ai\/artifact\/[\w-]+" target="_blank" rel="noopener">Senchi test plan: Help and What&#39;s new<\/a>/)
    // Unreleased grows with every pull request: check the groups a tester must and mustn't see, not the whole list
    const labels = top!.groups.map(g => g.label)
    expect(labels).toEqual(expect.arrayContaining(['Help and What\'s new', 'For testers']))
    expect(labels).not.toContain('Platform')
  })

  it('every Retest line links its plan', () => {
    for (const r of releases.filter(r => r.retest)) {
      const lines = r.retest!.html.match(/<li>[\s\S]*?<\/li>/g) ?? []
      expect(lines.length, r.version).toBeGreaterThan(0)
      for (const l of lines) expect(l, r.version).toMatch(/<a href="https:\/\//)
    }
  })

  it('reader comments never reach the page; repository links become words', () => {
    const parsed = parseReleases('## 9.9.9 — 1 Jan 2027 — Test\n\n**Hosts** <!-- for: host -->\n- See [the guide](../paystack-test-guide.md) <!-- note -->\n\n**Everyone** <!-- for: everyone -->\n- [Site](https://example.com)\n')
    expect(parsed[0]!.groups[0]).toMatchObject({ label: 'Hosts', audience: ['host'] })
    expect(parsed[0]!.groups[0]!.html).toBe('<ul>\n<li>See <span>the guide</span></li>\n</ul>')
    expect(parsed[0]!.groups[1]!.audience).toEqual(['tester', 'host', 'partner', 'sys-admin'])
    expect(parsed[0]!.groups[1]!.html).toContain('target="_blank"')
  })

  it('reads dates as written in the headings', () => {
    expect(releaseDate('29 Nov 2026')).toBe('2026-11-29')
    expect(releaseDate('3 January 2027')).toBe('2027-01-03')
    expect(releaseDate('soon')).toBeNull()
  })
})
