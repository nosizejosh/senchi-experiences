/**
 * The in-app manual (#332, D91, D92): every page in docs/manual says who it
 * is for; sys-admin pages never reach testers, hosts or partners, not even
 * as a link; the "?" finds the right section from the feature map; and the
 * manual adds nothing to guest pages or /lab's own page.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AUDIENCES, canRead, htmlFor, manualFor, parseFrontmatter, renderManualPage, type Audience } from '../../../layers/manual/server/lib/manualDoc'
import { routePattern } from '../../../layers/shared/shared/utils/featureMap'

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
    const forTester = htmlFor(signingIn, readable(['tester']))
    expect(forTester).not.toContain('platform-switches')
    expect(forTester).toContain('<span>Platform switches</span>')
    expect(htmlFor(signingIn, readable(['sys-admin']))).toContain('href="./platform-switches"')
    // Files outside the manual (code docs, decisions) never become links
    expect(pages.find(p => p.slug === 'payments-console')!.html).not.toContain('paystack-test-guide.md"')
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

  it('/lab\'s own pages use only the "?" link, not the manual', () => {
    for (const f of ['layers/testlab/app/pages/lab/index.vue', 'layers/testlab/app/pages/lab/report/[assignmentId]/[caseId].vue']) {
      const s = read(f)
      expect(s).toContain('<HelpButton lab />')
      expect(s).not.toMatch(/ManualView|\/api\/manual|marked/)
    }
  })

  it('the help button stays out of guest files', () => {
    const guest = ['app/pages/index.vue', 'app/pages/privacy.vue', 'app/error.vue']
    for (const f of guest) expect(read(f)).not.toContain('HelpButton')
  })
})
