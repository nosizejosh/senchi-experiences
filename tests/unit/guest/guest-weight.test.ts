/**
 * Guest pages stay light (#243, D53): they render without Nuxt UI's <UApp>
 * and its stylesheet. So the guest sheet (main.css) never imports Nuxt UI,
 * guest files never use Nuxt UI's colour utilities (they'd be unstyled), and
 * guest files use the guest toast, not Nuxt UI's.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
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
const backOffice = (f: string) => /components\/(Catalogue|Admin|Host|Partner|Product|Schedule|Theme(Editor|Form|Preview))/.test(f) && !/ProductPhoto|ThemeScope/.test(f)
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
    // Drawn on the server and never hydrated (`<Lazy… hydrate-never>`), so the browser downloads neither the piece nor its icon
    const serverOnly = ['layers/catalogue/app/components/ExperienceQuestions.vue', 'layers/themes/app/components/ThemeDetails.vue']
    const template = (f: string) => read(f).slice(read(f).indexOf('<template>'))
    const uses = (f: string) => [...template(f).matchAll(/<((?:Lazy)?U[A-Z][A-Za-z]+|(?:lazy-)?u-[a-z-]+)/g)].map(m => m[1])
    for (const f of serverOnly) {
      expect(uses(f), f).toEqual(['UIcon'])
      const drawn = guestFiles.filter(g => g.endsWith('.vue')).flatMap(g => [...template(g).matchAll(new RegExp(`<(?:Lazy)?${componentName(f)}\\b[^>]*>`, 'g'))].map(m => m[0]))
      expect(drawn.length, f).toBeGreaterThan(0)
      expect(drawn.filter(t => !/^<Lazy.*\bhydrate-never\b/s.test(t)), f).toEqual([])
    }
    // And every page that says it is a guest page, in any layer (booking, groups, trails, organisers…)
    const pages = readdirSync(join(root, 'layers')).filter(l => existsSync(join(root, 'layers', l, 'app/pages'))).flatMap(l => files(join('layers', l, 'app/pages')))
      .filter(f => f.endsWith('.vue') && /layout: 'guest'/.test(read(f)))
    expect(pages.length).toBeGreaterThan(20)
    const checked = [...new Set([...guestFiles.filter(f => f.endsWith('.vue')), ...pages])].filter(f => !serverOnly.includes(f))
    expect(checked.flatMap(f => uses(f).map(u => `${f}: <${u}>`))).toEqual([])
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
})
