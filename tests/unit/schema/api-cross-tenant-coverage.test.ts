/**
 * #74 guard: every back-office route under /api/host, /api/org and /api/partner (#64) is either
 * tried with another tenant's ids by scripts/api-cross-tenant.mjs (which runs
 * in the smoke test) or listed as exempt with a reason. A new route fails
 * here until it is in one of the two lists.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COVERED, EXEMPT } from '../../../scripts/api-cross-tenant-routes.mjs'

const root = join(__dirname, '../../..')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

const apiDirs = [join(root, 'server/api'), ...readdirSync(join(root, 'layers')).map(l => join(root, 'layers', l, 'server/api'))]
const routes = apiDirs
  .filter(d => { try { return statSync(d).isDirectory() } catch { return false } })
  .flatMap(d => walk(d).map(f => relative(d, f).split('\\').join('/')))
  .filter(f => /^(host|org|partner)\//.test(f) && f.endsWith('.ts'))

describe('API cross-tenant coverage (#74)', () => {
  it('finds the back-office routes', () => {
    expect(routes.length).toBeGreaterThan(20)
  })

  it.each(routes)('%s is checked across tenants or exempt with a reason', (route) => {
    const listed = COVERED.includes(route) || route in EXEMPT
    expect(listed).toBe(true)
  })

  it('lists no route that no longer exists', () => {
    for (const r of [...COVERED, ...Object.keys(EXEMPT)]) expect(routes).toContain(r)
  })

  it('the script has a check for each covered route', () => {
    const script = readFileSync(join(root, 'scripts/api-cross-tenant.mjs'), 'utf8')
    // Every covered route's last fixed path word appears in a request in the script
    for (const r of COVERED) {
      const words = r.replace(/\.(get|post|patch|delete|put)\.ts$/, '').split('/').filter(w => !w.startsWith('[') && w !== 'index')
      expect(script, r).toContain(`/${words[words.length - 1]}`)
    }
  })
})
