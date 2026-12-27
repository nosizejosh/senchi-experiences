/**
 * Guests read the site's name; 82Brands is in the legal lines only (#1074: "why 82brands and not
 * showupandgo?", Josh). `site-brand.test.ts` keeps the site's name out of the code; this keeps the
 * seller's off guest pages: the pages on the guest layout and every component they draw.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../../..')
function vue(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) vue(path, out)
    else if (name.endsWith('.vue')) out.push(path)
  }
  return out
}
const files = new Map([join(root, 'app'), join(root, 'layers')].flatMap(d => vue(d)).map(p => [relative(root, p).replaceAll('\\', '/'), readFileSync(p, 'utf8')]))

/** The pages on the guest layout, the layout, and every component they draw, however deep */
function guestFiles(): string[] {
  const seen = [...files].filter(([f, s]) => (f.includes('/pages/') && /layout:\s*'guest'/.test(s)) || f.endsWith('/layouts/guest.vue')).map(([f]) => f)
  const components = [...files.keys()].filter(f => f.includes('/components/'))
  for (const f of seen) {
    const tags = new Set([...files.get(f)!.matchAll(/<(?:Lazy)?([A-Z]\w+)/g)].map(m => m[1]!))
    for (const c of components) if (!seen.includes(c) && tags.has(basename(c, '.vue').replace(/\.client$/, ''))) seen.push(c)
  }
  return seen
}

/** Where the seller is a party to what the page says: a contract or a notice */
const LEGAL = ['app/pages/terms.vue', 'app/pages/privacy.vue', 'layers/organisers/app/pages/organiser-agreement.vue']

/** What a guest page says about the seller, comments left out, that isn't a legal line */
export function sellerWords(source: string): string[] {
  const text = source.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
  const named = [...text.matchAll(/.{0,30}82Brands.{0,30}/gi)].map(m => m[0].trim())
  // "Sold by …" and the footer's © are the seller of record's own lines; anything else reads as the site's name
  const drawn = [...text.matchAll(/(.{0,40})\{\{\s*seller\s*\}\}/g)].filter(m => !/(Sold by |© \{\{ year \}\} )$/.test(m[1]!)).map(m => m[0].trim())
  return [...named, ...drawn]
}

describe('82Brands on guest pages (#1074)', () => {
  it('knows a legal line from the site speaking', () => {
    expect(sellerWords('<p>Sold by {{ seller }}; each partner runs their part.</p>\n© {{ year }} {{ seller }}.\n// 82Brands decides\n<!-- 82Brands -->')).toEqual([])
    expect(sellerWords('<p>Ask {{ seller }} on WhatsApp</p>')).toHaveLength(1)
    expect(sellerWords("mismatch: 'No card was made. 82Brands has been told.'")).toHaveLength(1)
  })
  it('reads the guest pages and what they draw', () => {
    const guest = guestFiles()
    expect(guest.length).toBeGreaterThan(60)
    expect(guest).toEqual(expect.arrayContaining(['layers/booking/app/pages/gift/[token].vue', 'layers/booking/app/components/BookSheet.vue', 'layers/themes/app/layouts/guest.vue']))
    expect(guest.filter(f => f.includes('/pages/admin/'))).toEqual([])
  })
  it('no guest page or component says it, but in a legal line', () => {
    const found = guestFiles().filter(f => !LEGAL.includes(f)).flatMap(f => sellerWords(files.get(f)!).map(w => `${f}: ${w}`))
    expect(found, 'say the site\'s name (useSiteBrand()), or "I"').toEqual([])
  })
})
