/**
 * #331 guard (D90): docs/feature-map.md has a row for every page, every
 * public API v1 route and the MCP server, and every row points at things that exist: routes,
 * manual pages and their sections, scripts the smoke test runs, unit tests
 * and smoke steps. Rows that no automated check proves are listed in Gaps
 * with an issue.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseFeatureMap, headingSlug } from '../../../layers/shared/shared/utils/featureMap'

const root = join(__dirname, '../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const map = parseFeatureMap(read('docs/feature-map.md'))
const smoke = read('.github/workflows/smoke.yml')

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}
const layerDirs = (sub: string) => readdirSync(join(root, 'layers')).map(l => join(root, 'layers', l, sub))

/** app/pages/admin/[tenant_slug]/system/index.vue → /admin/[tenant_slug]/system */
function pageRoute(rel: string) {
  const parts = rel.replace(/\\/g, '/').replace(/\.vue$/, '').split('/').filter(s => s !== 'index')
  return `/${parts.join('/')}`
}
const pageFiles = [join(root, 'app/pages'), ...layerDirs('app/pages')].flatMap(d => walk(d).filter(f => f.endsWith('.vue')).map(f => ({ file: relative(root, f), route: pageRoute(relative(d, f)) })))
const aliases = pageFiles.flatMap(({ file }) => {
  const m = read(file).match(/alias:\s*\[([^\]]*)\]/)
  return m ? [...m[1]!.matchAll(/['"]([^'"]+)['"]/g)].map(a => a[1]!.replace(/:(\w+)/g, '[$1]')) : []
})
const v1Routes = [join(root, 'server/api/v1'), ...layerDirs('server/api/v1')].flatMap(d => walk(d).filter(f => f.endsWith('.ts')).map((f) => {
  const m = relative(d, f).replace(/\\/g, '/').match(/^(.*)\.(get|post|put|patch|delete)\.ts$/)!
  const path = m[1]!.split('/').filter(s => s !== 'index').join('/')
  return `${m[2]!.toUpperCase()} /api/v1${path ? `/${path}` : ''}`
}))
// The MCP server (#120, D152): agents' other door, mapped like /api/v1
const mcpRoutes = layerDirs('server/routes').filter(d => existsSync(join(d, 'mcp.ts'))).map(() => 'POST /mcp')
const known = new Set([...pageFiles.map(p => p.route), ...aliases, ...v1Routes, ...mcpRoutes])
const mapped = new Set(map.rows.flatMap(r => r.routes))

describe('feature map (#331, D90)', () => {
  it('reads the map', () => {
    expect(map.rows.length).toBeGreaterThan(50)
    expect(pageFiles.length).toBeGreaterThan(40)
    expect(v1Routes.length).toBeGreaterThan(5)
  })

  it('IDs are unique', () => {
    const ids = map.rows.map(r => r.id)
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })

  it.each(pageFiles.map(p => [p.route, p.file]))('page %s (%s) has a row', (route) => {
    expect(mapped.has(route)).toBe(true)
  })

  it.each(v1Routes)('API route %s has a row', (route) => {
    expect(mapped.has(route)).toBe(true)
  })

  it.each(mcpRoutes)('the MCP server %s has a row', (route) => {
    expect(mapped.has(route)).toBe(true)
  })

  it('every route a row names exists', () => {
    expect([...mapped].filter(r => !known.has(r))).toEqual([])
  })

  it('every manual link points at a page and section that exist', () => {
    const bad: string[] = []
    for (const r of map.rows) {
      for (const { file, anchor } of r.manual) {
        const path = join('docs', file)
        if (!existsSync(join(root, path))) { bad.push(`${r.id}: ${file}`); continue }
        if (anchor) {
          const slugs = read(path).split('\n').filter(l => /^#{1,6} /.test(l)).map(l => headingSlug(l.replace(/^#+ /, '').replace(/<!--[\s\S]*?-->/g, '')))
          if (!slugs.includes(anchor)) bad.push(`${r.id}: ${file}#${anchor}`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('every check exists: smoke steps, scripts the smoke test runs, unit tests', () => {
    const steps = [...smoke.matchAll(/echo "== ([^"]+)"/g)].map(m => m[1]!)
    const bad: string[] = []
    for (const r of map.rows) {
      for (const c of r.checks) {
        if (c.kind === 'smoke' && !steps.some(s => s.startsWith(c.ref))) bad.push(`${r.id}: smoke: ${c.ref}`)
        if (c.kind === 'script' && !(existsSync(join(root, c.ref)) && smoke.includes(c.ref))) bad.push(`${r.id}: ${c.ref}`)
        if (c.kind === 'unit' && !existsSync(join(root, c.ref))) bad.push(`${r.id}: ${c.ref}`)
        if (c.kind === 'unknown') bad.push(`${r.id}: can't read "${c.ref}"`)
      }
    }
    expect(bad).toEqual([])
  })

  it('a "loads" row\'s pages are in the smoke step that renders them', () => {
    const start = smoke.indexOf('echo "== every back-office page renders')
    expect(start).toBeGreaterThan(0)
    const step = smoke.slice(start, smoke.indexOf('echo "==', start + 10))
    const bad: string[] = []
    for (const r of map.rows.filter(r => r.checks.some(c => c.kind === 'loads'))) {
      for (const route of r.routes) {
        const re = new RegExp(`${route.replace(/\[tenant_slug\]/g, '[a-z0-9-]+').replace(/\[\w+\]/g, '\\S+').replace(/\//g, '\\/')}(?=[\\s;]|$)`, 'm')
        if (!re.test(step)) bad.push(`${r.id}: ${route}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('every row without an automated check is in Gaps with an issue', () => {
    const missing = map.rows.filter(r => r.checks.length === 0 || r.checks.some(c => c.kind === 'loads')).map(r => r.id).filter(id => !map.gaps.some(g => g.id === id))
    expect(missing).toEqual([])
    expect(map.gaps.filter(g => !map.rows.some(r => r.id === g.id) || !/#\d+/.test(g.issue)).map(g => g.id)).toEqual([])
  })
})
