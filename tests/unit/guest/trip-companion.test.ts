/**
 * The trip on the day stays light and private (#132, D204 to D207): the
 * location code is loaded only when the guest turns Tell me when I arrive
 * on; guest files use no Nuxt UI, no back-office toast and no vue-i18n; the
 * check-in route takes no position; the family's page asks for nothing
 * private.
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const guest = ['layers/booking/app/components/LiveDay.vue', 'layers/booking/app/pages/live/[token].vue', 'layers/booking/app/utils/arrivalWatch.ts']

describe('trip companion on guest pages', () => {
  it('imports the arrival watcher only with import(), and only LiveDay uses it', () => {
    const live = read('layers/booking/app/components/LiveDay.vue')
    expect(live).toMatch(/await import\(['"]\.\.\/utils\/arrivalWatch['"]\)/)
    expect(live).not.toMatch(/^\s*import\s+\{[^}]*\}\s+from\s+['"][^'"]*arrivalWatch['"]/m)
    // A type-only import costs nothing at run time
    expect(live).toMatch(/import type \{ ArrivalWatch \} from/)
    expect(read('layers/booking/app/pages/booking/[code].vue')).toMatch(/<LazyLiveDay v-if=/)
  })
  it('uses no Nuxt UI component, toast or vue-i18n in guest files', () => {
    for (const f of guest) {
      const s = read(f)
      expect(s, f).not.toMatch(/<U[A-Z][A-Za-z]+/)
      expect(s, f).not.toMatch(/\buseToast\(|\buseI18n\(|\$t\(/)
    }
  })
  it('uses no Nuxt UI colour utilities in guest templates (they would be unstyled)', () => {
    const semantic = /(?<![\w(-])(?:hover:|focus-visible:|focus:)?(?:bg|text|ring|border|outline|divide)-(?:primary|secondary|muted|dimmed|toned|highlighted|elevated|accented|inverted|default)(?:\/\d+)?(?![\w-])/
    for (const f of guest.filter(x => x.endsWith('.vue'))) {
      const s = read(f)
      expect(s.slice(s.indexOf('<template>')), f).not.toMatch(semantic)
    }
  })
  it('watches location only after Allow, never on load', () => {
    const live = read('layers/booking/app/components/LiveDay.vue')
    expect(live).not.toMatch(/navigator\.geolocation/)
    const watch = read('layers/booking/app/utils/arrivalWatch.ts')
    expect(watch).not.toMatch(/\$fetch|fetch\(/)
  })
  it('check-in takes no position: its body is strict and names no lat or lng', () => {
    const route = read('layers/booking/server/api/bookings/[code]/checkin.post.ts')
    expect(route).toMatch(/\}\)\.strict\(\)/)
    expect(route).not.toMatch(/\blat\b|\blng\b|latitude|longitude/)
  })
  it('the family\'s page is not indexed and its route reads nothing private', () => {
    expect(read('layers/booking/app/pages/live/[token].vue')).toMatch(/robots: 'noindex, nofollow'/)
    const fam = read('layers/booking/server/utils/liveTrip.ts')
    const familyView = fam.slice(fam.indexOf('export async function familyView'), fam.indexOf('/* ---------- The guest\'s live day'))
    expect(familyView).not.toMatch(/contactPhone|contactEmail|code:|Pesewas|phone/)
  })
})
