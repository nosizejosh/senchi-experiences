/**
 * Guest pages stay light (#243, D53): they render without Nuxt UI's <UApp>
 * and its stylesheet. So the guest sheet (main.css) never imports Nuxt UI,
 * guest files never use Nuxt UI's colour utilities (they'd be unstyled), and
 * guest files use the guest toast, not Nuxt UI's.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

function files(dir: string): string[] {
  const out: string[] = []
  for (const f of readdirSync(join(root, dir))) {
    const p = join(dir, f)
    if (statSync(join(root, p)).isDirectory()) {
      if (f !== 'admin' && f !== 'node_modules') out.push(...files(p))
    }
    else if (/\.(vue|ts)$/.test(f)) out.push(p)
  }
  return out
}
// What guest pages are built from: the themes and catalogue layers (not their admin pages), the album (#133), guest help (#334) and app/ (home, privacy, error)
const layerFiles = [...files('layers/themes/app'), ...files('layers/catalogue/app'), ...files('layers/memories/app'), ...files('layers/manual/app/pages/help'), 'layers/manual/app/composables/useAskPerson.ts', 'app/pages/index.vue', 'app/pages/privacy.vue', 'app/error.vue']
// Back-office components that live in these layers, known by their name
const backOffice = (f: string) => /components\/(Catalogue|Fleet|Admin|Host|Partner|Product|Schedule|Theme(Editor|Form|Preview))/.test(f) && !/ProductPhoto|ThemeScope/.test(f)
const guestFiles = layerFiles.filter(f => !backOffice(f))
const componentName = (f: string) => f.split('/').pop()!.replace(/\.vue$/, '')

describe('guest pages without Nuxt UI', () => {
  it('skips no component a guest file uses (#393: a guest component named like a back-office one escaped)', () => {
    const used = new Set(guestFiles.filter(f => f.endsWith('.vue')).flatMap(f => [...read(f).matchAll(/<(?:Lazy)?([A-Z][A-Za-z0-9]+)/g)].map(m => m[1])))
    const skippedButUsed = layerFiles.filter(f => backOffice(f) && f.endsWith('.vue') && used.has(componentName(f)))
    expect(skippedButUsed).toEqual([])
  })

  it('main.css has no Nuxt UI; backoffice.css has it and BackofficeShell loads it', () => {
    expect(read('app/assets/css/main.css')).not.toMatch(/@import\s+["']@nuxt\/ui["']/)
    expect(read('app/assets/css/backoffice.css')).toMatch(/@import\s+["']@nuxt\/ui["']/)
    expect(read('app/components/BackofficeShell.vue')).toContain('backoffice.css')
    expect(read('app/app.vue')).toMatch(/LazyBackofficeShell v-else/)
  })

  it('main.css writes only the theme variables guest utilities use (#259)', () => {
    expect(read('app/assets/css/main.css')).not.toMatch(/@import\s+["']tailwindcss["'][^;]*theme\(static\)/)
  })

  it('guest files use no Nuxt UI colour utilities and no Nuxt UI toast', () => {
    const semantic = /(?<![\w(-])(?:hover:|focus-visible:|focus:)?(?:bg|text|ring|border|outline|divide)-(?:primary|secondary|muted|dimmed|toned|highlighted|elevated|accented|inverted|default)(?:\/\d+)?(?![\w-])/
    const offenders: string[] = []
    for (const f of guestFiles) {
      const s = read(f)
      // Class lists only: the template, and strings inside :class bindings
      const template = s.slice(s.indexOf('<template>'))
      if (s.includes('<template>') && semantic.test(template)) offenders.push(`${f}: ${template.match(semantic)![0]}`)
      if (/\buseToast\(/.test(s)) offenders.push(`${f}: useToast()`)
    }
    expect(offenders).toEqual([])
  })
  it('guest files use no Nuxt UI component: one icon brings its helpers to every guest page (#1166)', () => {
    const template = (f: string) => read(f).slice(read(f).indexOf('<template>'))
    const uses = (f: string) => [...template(f).matchAll(/<((?:Lazy)?U[A-Z][A-Za-z]+|(?:lazy-)?u-[a-z-]+)/g)].map(m => m[1])
    // Every page that says it is a guest page, in any layer, and every component those draw, however deep
    const vue = readdirSync(join(root, 'layers')).filter(l => existsSync(join(root, 'layers', l, 'app'))).flatMap(l => files(join('layers', l, 'app'))).filter(f => f.endsWith('.vue'))
    const byName = new Map(vue.filter(f => f.includes('/components/')).map(f => [componentName(f), f]))
    const pages = vue.filter(f => f.includes('/pages/') && /layout: 'guest'/.test(read(f)))
    expect(pages.length).toBeGreaterThan(20)
    const checked = new Set([...guestFiles.filter(f => f.endsWith('.vue')), ...pages, 'layers/themes/app/layouts/guest.vue'])
    for (const f of checked) {
      for (const m of read(f).matchAll(/<(?:Lazy)?([A-Z][A-Za-z0-9]+)|import\s[^;]*?\/([A-Za-z0-9]+)\.vue['"]/g)) {
        const drawn = byName.get((m[1] ?? m[2])!)
        if (drawn) checked.add(drawn)
      }
    }
    // It follows into other layers: the booking sheet is drawn by the planner
    expect([...checked]).toContain('layers/booking/app/components/BookSheet.vue')
    expect([...checked].flatMap(f => uses(f).map(u => `${f}: <${u}>`))).toEqual([])
  })
  it('the laptop calendar is loaded only on a tap: reka-ui and the date library are named nowhere else, and the calendar is only ever imported dynamically (#297, D186)', () => {
    const offenders: string[] = []
    for (const f of guestFiles) {
      const s = read(f)
      if (/(?:from|import\s*\()\s*['"](?:reka-ui|@internationalized\/date)/.test(s) && !f.includes('/calendar/')) offenders.push(`${f}: imports reka-ui or the date library`)
      // A static import of the calendar would put it in the page's own JavaScript
      if (/^\s*import\s[^;(]*?from\s+['"][^'"]*calendar\//m.test(s)) offenders.push(`${f}: imports the calendar statically`)
      if (!f.includes('/calendar/') && /<(?:Lazy)?LaptopCalendar/.test(s)) offenders.push(`${f}: uses the calendar as a component`)
    }
    expect(offenders).toEqual([])
    const util = read('layers/catalogue/app/utils/datePicker.ts')
    expect(util).toMatch(/import\(['"]\.\.\/calendar\/laptopCalendar['"]\)/)
    expect(util).toMatch(/hover: hover\) and \(pointer: fine/)
  })
  it('no guest page reaches the tax settings or a form\'s checks by a written import, however far (#1445: one line of the partner portal\'s brought them to every stay)', () => {
    const settings = (f: string) => /\/catalogue\/shared\/utils\/tax\.ts$|Check\.ts$/.test(f)
    // Not seen: a name Nuxt imports by itself (#1464), and a settings group's words; guest-scripts.mjs looks for both in the browser
    /** What a file fetches as it loads: not its types, and not what it imports when asked */
    const imports = (f: string) => [...read(f).matchAll(/^\s*(?:import|export)\s(?!type\b)[^;'"]*?from\s+['"](\.[^'"]+|~~\/[^'"]+)['"]/gm)]
      .filter(m => !/^\s*import\s*\{(?:\s*type\s[^,}]+,?)+\s*\}/.test(m[0]))
      .map(m => m[1]!.startsWith('~~/') ? m[1]!.slice(3) : join(dirname(f), m[1]!))
      .flatMap(p => [p, `${p}.ts`, `${p}/index.ts`].filter(x => existsSync(join(root, x)) && statSync(join(root, x)).isFile()).slice(0, 1))
    const road = (from: string): string[] | null => {
      const came = new Map([[from, '']])
      for (const f of came.keys()) {
        if (settings(f)) {
          const way = [f]
          while (came.get(way[0]!)) way.unshift(came.get(way[0]!)!)
          return way
        }
        if (/\.(?:ts|vue)$/.test(f)) for (const i of imports(f)) if (!came.has(i)) came.set(i, f)
      }
      return null
    }
    // It finds one where there is one: the back office's own page of them
    expect(road('layers/catalogue/app/pages/admin/[tenant_slug]/system/taxes.vue')).not.toBeNull()
    const vue = readdirSync(join(root, 'layers')).filter(l => existsSync(join(root, 'layers', l, 'app'))).flatMap(l => files(join('layers', l, 'app'))).filter(f => f.endsWith('.vue'))
    const byName = new Map(vue.filter(f => f.includes('/components/')).map(f => [componentName(f), f]))
    const drawn = new Set([...vue, ...files('app/pages')].filter(f => f.includes('/pages/') && /layout: 'guest'/.test(read(f))).add('app/error.vue').add('layers/themes/app/layouts/guest.vue'))
    // What they draw, `Lazy…` pieces too: some are fetched as the page loads
    for (const f of drawn) for (const m of read(f).matchAll(/<(?:Lazy)?([A-Z][A-Za-z0-9]+)/g)) if (byName.has(m[1]!)) drawn.add(byName.get(m[1]!)!)
    expect([...drawn]).toContain('app/pages/index.vue')
    expect([...drawn]).toContain('layers/trails/app/components/HuntOnSale.vue')
    expect([...drawn].flatMap(f => road(f)?.join(' → ') ?? [])).toEqual([])
  })
})
