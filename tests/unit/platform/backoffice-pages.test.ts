import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BACKOFFICE_PAGES, PARTNER_PAGES, RECORD_PAGES, SKIPPED } from '../../../scripts/lib/backoffice-pages.mjs'

/**
 * #471: the back-office axe gate checks a hand-written list of pages. A new page
 * under pages/admin must join it (or RECORD_PAGES, or SKIPPED with a reason),
 * or it would never be checked and nobody would notice.
 */
const root = join(__dirname, '../../..')
const walk = (d: string): string[] => existsSync(d) ? readdirSync(d).flatMap(n => statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]) : []
const dirs = [join(root, 'app/pages'), ...readdirSync(join(root, 'layers')).map(l => join(root, 'layers', l, 'app/pages'))]
const routes = [...new Set(dirs.flatMap(d => walk(join(d, 'admin')).filter(f => f.endsWith('.vue')).map(f =>
  '/' + relative(d, f).replace(/\\/g, '/').replace(/\.vue$/, '').split('/').filter(s => s !== 'index').join('/'))))]
// '/admin/senchi/help/bookings' → '/admin/[tenant_slug]/help/[[slug]]' and the like
// A tab in the address (?tab=) is the same page
const asRoute = (p: string) => p.replace(/\?.*$/, '').replace(/^\/admin\/(senchi|82brands|dodi-world)/, '/admin/[tenant_slug]').replace(/\/system\/themes\/[^/]+$/, '/system/themes/[slug]').replace(/\/cars\/new$/, '/cars/[id]').replace(/\/help(\/[^/]+)?$/, '/help/[[slug]]')

describe('the back-office axe gate covers every admin page (#471)', () => {
  it('finds the admin pages', () => {
    expect(routes.length).toBeGreaterThan(30)
  })
  it('each is listed, opened from a record, or skipped with a reason', () => {
    const covered = new Set([...BACKOFFICE_PAGES.map(asRoute), ...PARTNER_PAGES.map(asRoute), ...RECORD_PAGES, ...Object.keys(SKIPPED)])
    expect(routes.filter(r => !covered.has(r)).sort()).toEqual([])
  })
  it('partner mode is checked as a partner\'s owner, never skipped (#592)', () => {
    for (const r of ['/admin/[tenant_slug]/partner', '/admin/[tenant_slug]/partner/trips', '/admin/[tenant_slug]/partner/money']) {
      expect(PARTNER_PAGES.map(asRoute), r).toContain(r)
      expect(Object.keys(SKIPPED)).not.toContain(r)
    }
  })
  it('lists no page that no longer exists', () => {
    expect([...BACKOFFICE_PAGES.map(asRoute), ...PARTNER_PAGES.map(asRoute), ...RECORD_PAGES, ...Object.keys(SKIPPED)].filter(r => !routes.includes(r))).toEqual([])
  })
})

describe('a box that scrolls sideways takes keyboard focus (#471)', () => {
  // axe's scrollable-region-focusable: a wide table on a phone can't be scrolled from the keyboard otherwise.
  // CI found two the local run missed, because they scroll only with more rows or months of data
  it('every overflow-x-auto element in a .vue file has tabindex="0"', () => {
    const files = [join(root, 'app'), ...readdirSync(join(root, 'layers')).map(l => join(root, 'layers', l, 'app'))].flatMap(walk).filter(f => f.endsWith('.vue'))
    const bad: string[] = []
    for (const f of files) {
      const text = readFileSync(f, 'utf8')
      for (const m of text.matchAll(/<[a-zA-Z][^>]*\boverflow-x-auto\b[^>]*>/g)) if (!/tabindex="0"/.test(m[0])) bad.push(`${relative(root, f)}: ${m[0].slice(0, 80)}`)
    }
    expect(bad).toEqual([])
  })
})
