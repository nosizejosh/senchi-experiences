/**
 * Guests read the site's name. The seller of record (82Brands) stays in the
 * legal lines: the booking terms, the privacy notice, the organiser agreement,
 * the footer, "Sold by" and receipts (#1074, #1162). site-brand.test.ts stops
 * the site's name being written in code; this stops a guest page naming the
 * company instead of speaking as the site.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

function vueFiles(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(join(root, p)).isDirectory()) return f === 'admin' ? [] : vueFiles(p)
    return f.endsWith('.vue') ? [p] : []
  })
}

/** Every page that says it is a guest page, the guest layout, and every component those draw, however deep */
function guestFiles(): string[] {
  const all = ['app', ...readdirSync(join(root, 'layers')).map(l => join('layers', l, 'app')).filter(d => existsSync(join(root, d)))].flatMap(vueFiles)
  const byName = new Map(all.filter(f => f.includes('/components/')).map(f => [f.split('/').pop()!.replace(/(\.client|\.server)?\.vue$/, ''), f]))
  const found = new Set([...all.filter(f => f.includes('/pages/') && /layout: 'guest'/.test(read(f))), 'layers/themes/app/layouts/guest.vue', 'app/error.vue'])
  for (const f of found) {
    for (const m of read(f).matchAll(/<(?:Lazy)?([A-Z][A-Za-z0-9]+)|import\s[^;]*?\/([A-Za-z0-9]+)\.vue['"]/g)) {
      const drawn = byName.get((m[1] ?? m[2])!)
      if (drawn) found.add(drawn)
    }
  }
  return [...found]
}

/** Pages that are the legal words themselves */
const LEGAL_PAGES = ['app/pages/terms.vue', 'app/pages/privacy.vue', 'layers/organisers/app/pages/organiser-agreement.vue']
/** The legal lines elsewhere, each exactly as written: anything else in these files still fails */
const DECLARED = /^const seller = (useRuntimeConfig\(\)\.public|config)\.sellerName as string$/m
const SOLD_BY = 'Sold by {{ seller }}'
const TERMS_BOX = ':seller="seller"'
const LEGAL_LINES: Record<string, (string | RegExp)[]> = {
  'layers/themes/app/layouts/guest.vue': [DECLARED, '© {{ year }} {{ seller }}.'],
  'layers/booking/app/components/BookSheet.vue': [DECLARED, SOLD_BY],
  'layers/booking/app/components/TermsAgree.vue': [/^\s*seller: string$/m, SOLD_BY],
  'layers/booking/app/pages/booking/[code].vue': [DECLARED, SOLD_BY, TERMS_BOX],
  'layers/booking/app/pages/gift/index.vue': [DECLARED, SOLD_BY],
  'layers/catalogue/app/pages/experiences/[slug].vue': [DECLARED, SOLD_BY, 'productFaqs({ ...e.value, launchTerms: launchTerms.value }, seller)']
}
const NAMES_THE_COMPANY = /82Brands|sellerName|\.seller\b|\bseller\b/i

const uncommented = (s: string) => s.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

/** The lines of a guest file that name the company and aren't one of its legal lines */
function outsideLegal(file: string, source: string): string[] {
  if (LEGAL_PAGES.includes(file)) return []
  let rest = uncommented(source)
  for (const line of LEGAL_LINES[file] ?? []) rest = typeof line === 'string' ? rest.split(line).join('') : rest.replace(new RegExp(line.source, `${line.flags}g`), '')
  return rest.split('\n').filter(l => NAMES_THE_COMPANY.test(l)).map(l => `${file}: ${l.trim().slice(0, 160)}`)
}

describe('guest pages speak as the site, not the company that sells (#1074)', () => {
  const files = guestFiles()

  it('looks at the guest pages and what they draw', () => {
    expect(files.length).toBeGreaterThan(60)
    expect(files).toContain('layers/booking/app/pages/gift/[token].vue')
    expect(files).toContain('layers/booking/app/components/BookSheet.vue')
  })

  it('names the company only in the legal lines', () => {
    expect(files.flatMap(f => outsideLegal(f, read(f))), 'say it in the site\'s own voice ("I"); brand words through useSiteBrand() (D355)').toEqual([])
  })

  it('a new use in a file with a legal line still fails', () => {
    const page = 'layers/booking/app/pages/booking/[code].vue'
    expect(outsideLegal(page, '<p>82Brands has been told.</p>')).toHaveLength(1)
    expect(outsideLegal(page, '<p>Ask {{ seller }} about it.</p>')).toHaveLength(1)
    expect(outsideLegal(page, '<p>Sold by {{ seller }}.</p>\n// 82Brands in a comment')).toEqual([])
  })

  it('every legal line listed is still there', () => {
    for (const f of LEGAL_PAGES) expect(files, f).toContain(f)
    for (const [f, lines] of Object.entries(LEGAL_LINES)) {
      for (const line of lines) expect(typeof line === 'string' ? read(f).includes(line) : line.test(read(f)), `${f}: ${line}`).toBe(true)
    }
  })
})
