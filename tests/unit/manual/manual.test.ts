/**
 * The in-app manual (#332, D91, D92): every page in docs/manual says who it
 * is for; sys-admin pages never reach testers, hosts or partners, not even
 * as a link; the "?" finds the right section from the feature map; and the
 * manual adds nothing to guest pages or /lab's own page.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AUDIENCES, canRead, headingsFor, htmlFor, manualFor, parseFrontmatter, partsFor, renderManualPage, type Audience } from '../../../layers/manual/server/lib/manualDoc'
import { routePattern } from '../../../layers/shared/shared/utils/routePattern'

const root = join(__dirname, '../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const files = readdirSync(join(root, 'docs/manual')).filter(f => f.endsWith('.md')).sort()
const pages = files.map(f => renderManualPage(f, read(`docs/manual/${f}`), files))
const featureMap = read('docs/feature-map.md')
const readable = (who: Audience[]) => new Set(pages.filter(p => canRead(p, new Set(who))).map(p => p.slug))

/** Payments, platform switches, security, audit log and the other staff pages (D92) */
const SYS_ADMIN_ONLY = ['payments-console', 'platform-switches', 'security', 'audit-log', 'themes', 'guest-site', 'guest-app', 'payment-terms', 'test-lab']

describe('manual pages (#332, D92)', () => {
  it.each(files)('%s has a title, an order and an audience', (f) => {
    const { data } = parseFrontmatter(read(`docs/manual/${f}`))
    expect(data.title?.length).toBeGreaterThan(3)
    expect(typeof data.order).toBe('number')
    expect(data.audience.length).toBeGreaterThan(0)
    // Only known audiences: a typo would hide the page from everyone but sys-admins
    const line = read(`docs/manual/${f}`).match(/^audience:\s*\[(.*)\]$/m)![1]!
    expect(line.split(',').map(s => s.trim()).every(a => (AUDIENCES as readonly string[]).includes(a))).toBe(true)
  })

  it('slugs are unique', () => {
    expect(new Set(pages.map(p => p.slug)).size).toBe(pages.length)
  })

  it('sys-admin pages are for sys-admins only', () => {
    for (const slug of SYS_ADMIN_ONLY) {
      const page = pages.find(p => p.slug === slug)!
      expect(page, slug).toBeDefined()
      expect(page.audience).toEqual(['sys-admin'])
      for (const who of ['tester', 'host', 'partner'] as Audience[]) expect(readable([who]).has(slug), `${who} reads ${slug}`).toBe(false)
    }
  })

  it('testers read their own pages first, and signing in', () => {
    expect([...readable(['tester'])]).toEqual(['signing-in', 'lab-rounds', 'lab-reporting', 'lab-pay', 'help'])
  })

  it('a page with no audience is for sys-admins only (fail closed)', () => {
    const p = renderManualPage('99-new.md', '# New\n\nHello', ['99-new.md'])
    expect(canRead(p, new Set(['tester', 'host', 'partner']))).toBe(false)
    expect(canRead(p, new Set(['sys-admin']))).toBe(true)
  })

  it('links to pages a reader can\'t open become plain words', () => {
    const signingIn = pages.find(p => p.slug === 'signing-in')!
    expect(signingIn.html).toContain('href="manual:platform-switches"')
    const forTester = htmlFor(signingIn, readable(['tester']), new Set(['tester']))
    expect(forTester).not.toContain('platform-switches')
    expect(forTester).toContain('<span>Platform switches</span>')
    expect(htmlFor(signingIn, readable(['sys-admin']), new Set(['sys-admin']))).toContain('href="./platform-switches"')
    // Files outside the manual (code docs, decisions) never become links
    expect(pages.find(p => p.slug === 'payments-console')!.html).not.toContain('paystack-test-guide.md"')
  })

  it('staff sections inside shared pages reach only sys-admins (D92)', () => {
    for (const who of ['tester', 'host', 'partner'] as Audience[]) {
      const readers = new Set<Audience>([who])
      for (const p of pages.filter(p => canRead(p, readers))) {
        const html = htmlFor(p, readable([who]), readers)
        const where = `${who} reading ${p.slug}`
        expect(html, where).not.toMatch(/NUXT_|\(82Brands\)<\/h|System maintenance \(keeping/)
        expect(headingsFor(p, readers).map(h => h.text).join('|'), where).not.toMatch(/\(82Brands\)|The System area/)
      }
    }
    const orgs = pages.find(p => p.slug === 'organisations')!
    expect(htmlFor(orgs, readable(['sys-admin']), new Set(['sys-admin']))).toContain('id="adding-a-host-or-partner-82brands"')
    expect(htmlFor(orgs, readable(['host']), new Set(['host']))).toContain('id="becoming-a-host-partner--full-tenant"')
    // A tagged section ends at the next heading at its level: the guests' paragraph after The System area stays for everyone
    expect(htmlFor(pages.find(p => p.slug === 'roles-and-access')!, readable(['host']), new Set(['host']))).toContain('Guests who book never have accounts')
  })

  it('raw HTML in a page is shown as text, never run', () => {
    const p = renderManualPage('98-x.md', '---\naudience: [host]\n---\n\nHi <img src=x onerror=alert(1)>\n\n<script>alert(2)</script>\n', ['98-x.md'])
    expect(p.html).not.toMatch(/<img|<script/)
    expect(p.html).toContain('&lt;img')
  })

  it('search lists ## and ### only, with each its own first line', () => {
    const p = renderManualPage('97-x.md', '# T\n\n## One\n\nFirst.\n\n#### Deep\n\nDeep line.\n\n### Two\n\nSecond.\n', ['97-x.md'])
    expect(p.headings.map(h => [h.text, h.description])).toEqual([['One', 'First.'], ['Two', 'Second.']])
  })

  it('headings carry the anchors the feature map uses', () => {
    const reporting = pages.find(p => p.slug === 'lab-reporting')!
    expect(reporting.html).toContain('<h2 id="sending-a-report">')
    expect(reporting.headings.find(h => h.id === 'writing-up-a-failure')?.description).toMatch(/^A fail or a block/)
    expect(reporting.html).not.toMatch(/<h1/)
  })
})

describe('the "?" button (#332)', () => {
  it('turns the router\'s path into the feature map\'s route', () => {
    expect(routePattern('/admin/:tenant_slug()/catalogue/products/:id()')).toBe('/admin/[tenant_slug]/catalogue/products/[id]')
    expect(routePattern('/lab/report/:assignmentId()/:caseId()')).toBe('/lab/report/[assignmentId]/[caseId]')
    expect(routePattern('/lab/help/:slug?')).toBe('/lab/help/[[slug]]')
    expect(routePattern('/admin/:tenant_slug()/system/')).toBe('/admin/[tenant_slug]/system')
    expect(routePattern('/lab')).toBe('/lab')
  })

  it('finds the section the reader may open, or nothing', () => {
    expect(manualFor('/lab/report/[assignmentId]/[caseId]', featureMap, readable(['tester']))).toEqual({ slug: 'lab-reporting', anchor: 'sending-a-report' })
    expect(manualFor('/admin/[tenant_slug]/catalogue', featureMap, readable(['host']))).toEqual({ slug: 'catalogue', anchor: 'products' })
    expect(manualFor('/admin/[tenant_slug]/system/payments', featureMap, readable(['sys-admin']))).toEqual({ slug: 'payments-console', anchor: null })
    expect(manualFor('/admin/[tenant_slug]/system/payments', featureMap, readable(['host', 'partner', 'tester']))).toBeNull()
    expect(manualFor('/no/such/page', featureMap, readable(['sys-admin']))).toBeNull()
  })
})

describe('weight and dependencies (#332, D91)', () => {
  it('no Nuxt Content: no public query endpoint, no SQLite', () => {
    const pkg = JSON.parse(read('package.json'))
    expect({ ...pkg.dependencies, ...pkg.devDependencies }['@nuxt/content']).toBeUndefined()
  })

  it('/lab\'s own pages use only a plain "?" link, not the manual', () => {
    for (const f of ['layers/testlab/app/pages/lab/index.vue', 'layers/testlab/app/pages/lab/report/[assignmentId]/[caseId].vue']) {
      const s = read(f)
      // A plain link (the "?"), not HelpButton or the manual: /lab loads nothing more (#332)
      expect(s).toMatch(/<UButton to="\/lab\/help\?for=\/lab[^"]*"/)
      expect(s).not.toMatch(/HelpButton|ManualView|\/api\/manual|marked/)
    }
  })

  it('Help stays out of guest pages: no guest-layout page uses the button or the manual', () => {
    const walk = (d: string): string[] => readdirSync(join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(`${d}/${e.name}`)) : e.name.endsWith('.vue') ? [`${d}/${e.name}`] : [])
    const guestPages = ['app', ...readdirSync(join(root, 'layers')).map(l => `layers/${l}/app`)]
      .flatMap(d => { try { return walk(d) } catch { return [] } })
      .filter(f => /layout:\s*'guest'/.test(read(f)))
    expect(guestPages.length).toBeGreaterThan(10)
    for (const f of [...guestPages, 'app/error.vue']) expect(read(f), f).not.toMatch(/HelpButton|ManualView|\/api\/manual/)
  })
})

describe('a scout\'s part of the manual (#1196)', () => {
  it('is the section In the field, whole, and nothing else', () => {
    const help = partsFor(pages, 'scout')
    expect([...help.matchAll(/<h2 id="([^"]+)"/g)].map(m => m[1])).toEqual(['in-the-field'])
    expect(help).toContain('Fill the pack.')
    expect(help).toContain('<table>')
    expect(help).not.toContain('<a ')
  })
  it('is read in the manual by sys-admins alone', () => {
    const page = pages.find(p => p.slug === 'scouts')!
    expect(htmlFor(page, new Set(), new Set(['sys-admin']))).toContain('id="in-the-field"')
    for (const who of AUDIENCES.filter(a => a !== 'sys-admin' && a !== 'scout')) expect(canRead(page, new Set([who])), who).toBe(false)
    // A page has no scout of its own: their phone is sent sections, never pages
    expect(pages.filter(p => p.audience.includes('scout'))).toEqual([])
  })
})
