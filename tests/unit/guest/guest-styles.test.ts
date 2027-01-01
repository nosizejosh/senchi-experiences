/**
 * #722: main.css names what Tailwind reads for guest pages (`source(none)`),
 * so a layer it doesn't name has classes that are never written: `pb-44` on
 * the album and `scroll-mt-4` in guest help did nothing. Every guest page, and
 * every file a guest layer has that isn't back office, is read.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../../..')
const css = readFileSync(join(root, 'app/assets/css/main.css'), 'utf8')

function vueFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? vueFiles(p) : p.endsWith('.vue') ? [p] : []
  })
}

/** `@source "x"` reads x; `@source not "x"` leaves it out. `*` and `{A,B}` as Tailwind reads them */
function sources(not: boolean): RegExp[] {
  const re = not ? /@source\s+not\s+"([^"]+)"/g : /@source\s+"([^"]+)"/g
  return [...css.matchAll(re)].map((m) => {
    const path = relative(root, resolve(root, 'app/assets/css', m[1]!))
    const pattern = path.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\{([^}]*)\}/g, (_, a: string) => `(?:${a.replaceAll(',', '|')})`).replaceAll('*', '[^/]*')
    return new RegExp(`^${pattern}(?:/|$)`)
  })
}

const isRead = (file: string) => sources(false).some(r => r.test(file)) && !sources(true).some(r => r.test(file))

const guestLayers = readdirSync(join(root, 'layers'))
  .filter(l => vueFiles(join(root, 'layers', l, 'app/pages')).some(f => /layout:\s*'guest'/.test(readFileSync(f, 'utf8'))))

describe('the guest stylesheet reads every guest layer', () => {
  it('finds the layers with guest pages', () => {
    expect(guestLayers).toEqual(expect.arrayContaining(['booking', 'catalogue', 'groups', 'manual', 'memories', 'themes', 'trails']))
  })

  it.each(guestLayers)('%s', (layer) => {
    // Back office is what needs Nuxt UI's components, or says admin or lab in its path
    const guestFiles = vueFiles(join(root, 'layers', layer, 'app'))
      .map(f => relative(root, f))
      .filter(f => !/\/(admin|lab)\//.test(f) && !/<U[A-Z]/.test(readFileSync(join(root, f), 'utf8')))
      .filter(f => !/layers\/booking\/app\/components\/(Admin|Attention|BookingTest|HostToday|Partner|Reconcile)/.test(f))
      // Scout mode and System's cards are the back office's (D443); guests get the guide alone (#1128)
      .filter(f => layer !== 'field' || /\/(?:pages\/guide\/|components\/Guide[A-Z])/.test(f))
    expect(guestFiles.length).toBeGreaterThan(0)
    expect(guestFiles.filter(f => !isRead(f))).toEqual([])
  })
})
