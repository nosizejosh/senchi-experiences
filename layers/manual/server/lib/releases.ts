/**
 * What's new (#333, D93) from the entries in docs/unreleased/, folded into one
 * section (D379, layers/shared/shared/utils/unreleased.ts), and
 * docs/releases.md, read at build time, one after the other:
 *
 *   ## Unreleased                         ← docs/unreleased/: on the test site (develop), not yet released
 *   ## 0.2.0 — 20 Dec 2026 — Slices 1 to 3  ← docs/releases.md
 *
 *   One line about the release.
 *
 *   **Retest**                            ← test-plan sections to run again; testers and sys-admins
 *   - [Senchi test plan: guest booking](https://…): new G; changed B
 *
 *   **Help and What's new** <!-- for: tester, host, partner -->
 *   - …
 *
 * A group's readers follow `<!-- for: … -->` on its label line (`everyone` for
 * all four); a group without one is for sys-admins only, as manual pages are
 * (D92). Pure functions; the server decides who is asking.
 */
import { Marked } from 'marked'
import { AUDIENCES, STAFF_AUDIENCES, escapeHtml, webLink, type Audience } from './manualDoc'

export interface ReleaseGroup { label: string, audience: Audience[], html: string }
export interface Release {
  version: string
  unreleased: boolean
  /** ISO date, or null for Unreleased */
  date: string | null
  name: string
  intro: string
  retest: ReleaseGroup | null
  groups: ReleaseGroup[]
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** "29 Nov 2026" → "2026-11-29" */
export function releaseDate(s: string | undefined) {
  const m = s?.trim().match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})$/)
  const month = m ? MONTHS.indexOf(m[2]!.toLowerCase()) : -1
  return m && month >= 0 ? `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null
}

const marked = new Marked({
  gfm: true,
  renderer: {
    link({ href, tokens }) {
      const inner = this.parser.parseInline(tokens)
      // Web links open in a new tab; links into the repository stay words (D91)
      return webLink(href, inner) ?? `<span>${inner}</span>`
    },
    // Lines are often copied from issues: raw HTML is shown as text, never run
    html({ text }) {
      return escapeHtml(text)
    }
  }
})
const render = (md: string) => (marked.parse(md.replace(/<!--[\s\S]*?-->/g, '').trim(), { async: false }) as string).trim()

function readers(tag: string | undefined): Audience[] {
  if (!tag) return ['sys-admin']
  const list = tag.split(',').map(s => s.trim())
  if (list.includes('everyone')) return [...STAFF_AUDIENCES]
  return list.filter((a): a is Audience => (AUDIENCES as readonly string[]).includes(a))
}

export function parseReleases(md: string): Release[] {
  const out: Release[] = []
  for (const part of md.split(/^## /m).slice(1)) {
    const [heading = '', ...lines] = part.split('\n')
    const [version = '', date, ...name] = heading.split(' — ').map(s => s.trim())
    const unreleased = /^unreleased$/i.test(version)
    const release: Release = { version, unreleased, date: unreleased ? null : releaseDate(date), name: name.join(' — '), intro: '', retest: null, groups: [] }
    let label: string | null = null
    let audience: Audience[] = []
    let buf: string[] = []
    const flush = () => {
      if (label === null) {
        release.intro = render(buf.join('\n'))
      }
      else if (buf.join('').trim()) {
        const group = { label, audience, html: render(buf.join('\n')) }
        if (/^retest$/i.test(label)) release.retest = { ...group, audience: [...new Set<Audience>([...group.audience, 'tester'])] }
        else release.groups.push(group)
      }
      buf = []
    }
    for (const line of lines) {
      const g = line.match(/^\*\*(.+?)\*\*\s*(?:<!--\s*for:\s*([^>]*?)\s*-->)?\s*$/)
      if (g) {
        flush()
        label = g[1]!.trim()
        audience = readers(g[2])
      }
      else buf.push(line)
    }
    flush()
    out.push(release)
  }
  return out
}

/**
 * The releases this reader may see, with only their groups; a release with
 * none is left out. A release's intro paragraph has no readers of its own,
 * so it is for sys-admins only, like an untagged group.
 */
export function releasesFor(releases: Release[], who: Set<Audience>) {
  const can = (g: ReleaseGroup) => who.has('sys-admin') || g.audience.some(a => who.has(a))
  return releases
    .map(r => ({ ...r, retest: r.retest && can(r.retest) ? r.retest : null, groups: r.groups.filter(can) }))
    .filter(r => r.groups.length || r.retest)
    .map(({ retest, groups, intro, ...r }) => ({ ...r, intro: who.has('sys-admin') ? intro : '', retest: retest && { label: retest.label, html: retest.html }, groups: groups.map(g => ({ label: g.label, html: g.html })) }))
}
