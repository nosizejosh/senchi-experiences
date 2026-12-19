import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BACKOFFICE_PAGES, RECORD_PAGES, SKIPPED } from '../../../scripts/lib/backoffice-pages.mjs'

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
const asRoute = (p: string) => p.replace(/^\/admin\/(senchi|82brands)/, '/admin/[tenant_slug]').replace(/\/system\/themes\/[^/]+$/, '/system/themes/[slug]').replace(/\/help(\/[^/]+)?$/, '/help/[[slug]]')

describe('the back-office axe gate covers every admin page (#471)', () => {
  it('finds the admin pages', () => {
    expect(routes.length).toBeGreaterThan(30)
  })
  it('each is listed, opened from a record, or skipped with a reason', () => {
    const covered = new Set([...BACKOFFICE_PAGES.map(asRoute), ...RECORD_PAGES, ...Object.keys(SKIPPED)])
    expect(routes.filter(r => !covered.has(r)).sort()).toEqual([])
  })
  it('lists no page that no longer exists', () => {
    expect([...BACKOFFICE_PAGES.map(asRoute), ...RECORD_PAGES, ...Object.keys(SKIPPED)].filter(r => !routes.includes(r))).toEqual([])
  })
})
