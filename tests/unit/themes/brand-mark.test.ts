import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { BRAND_MARK } from '../../../layers/themes/shared/utils/brandMark'
import { nameLines, siteBrand } from '../../../layers/themes/shared/utils/siteBrand'
import { files, icons, MASKABLE_SCALE, lineIn, nameIn, tabIcon, TAB_SIZES } from '../../../scripts/brand-icons.mjs'

/** The logo has one drawing (#870, #917, D355, D385): the header, the icons and the files all come from brandMark.ts */
const root = join(__dirname, '../../..')
const read = (f: string) => readFileSync(join(root, f))
/** How far a picture is from a drawing: the mean difference of its pixels, 0 to 255. Two renderers smooth edges differently, so it's never quite 0 */
const apart = async (png: Buffer, svg: string, size: number) => {
  const raw = (s: sharp.Sharp) => s.flatten({ background: '#ffffff' }).raw().toBuffer({ resolveWithObject: true })
  const [a, b] = await Promise.all([raw(sharp(png)), raw(sharp(Buffer.from(svg), { density: 72 * 4 }).resize(size, size))])
  expect([a.info.width, a.info.height, a.info.channels]).toEqual([b.info.width, b.info.height, b.info.channels])
  return a.data.reduce((sum, v, i) => sum + Math.abs(v - b.data[i]!), 0) / a.data.length
}

describe('the logo', () => {
  it('the files are drawn from brandMark.ts and the tokens: run node scripts/brand-icons.mjs after a change', () => {
    for (const [name, svg] of Object.entries(files)) expect(read(`layers/themes/design/logo/${name}`).toString(), name).toBe(svg)
  })
  it('the calm mark is the same drawing, pin and all, in one colour (D420)', () => {
    expect(files['mark-calm.svg'].replace(/#[0-9a-f]{6}/g, '')).toBe(files['mark.svg'].replace(/#[0-9a-f]{6}/g, ''))
    for (const f of ['mark-calm.svg', 'wordmark-calm.svg', 'wordmark-calm-line.svg'] as const) expect(new Set([...files[f].matchAll(/#[0-9a-f]{6}/g)].map(m => m[0])).size, f).toBe(1)
    for (const m of [BRAND_MARK.full, BRAND_MARK.small]) expect(m.letter && m.pin && m.dot).toBeTruthy()
  })
  it('the white files are white alone, for an occasion\'s accent', () => {
    for (const f of ['mark-white.svg', 'wordmark-white.svg', 'wordmark-line-white.svg', 'wordmark-calm-line-white.svg', 'mark-calm-white.svg'] as const) expect(new Set([...files[f].matchAll(/#[0-9a-f]{6}/g)].map(m => m[0])), f).toEqual(new Set(['#ffffff']))
  })
  it('a name drawn as more than one path is refused, not cut short', () => {
    const file = (rest: string) => `<svg><g><path d="M0 0" fill="#ffffff"/></g>${rest}</svg>\n`
    expect(nameIn(file('<path d="M1 1M2 2" fill="#222222"/>'), 'a')).toBe('M1 1M2 2')
    expect(() => nameIn(file('<path d="M1 1" fill="#222222"/><path d="M2 2" fill="#222222"/>'), 'a')).toThrow('one path')
    expect(() => nameIn(file(''), 'a')).toThrow('one path')
  })
  it('the wordmark files keep the name in outlines beside the mark', () => {
    // Show Up And Go is eleven letters and ShowUpGo eight; o, p, d and A have a hole of their own
    const shapes = (f: keyof typeof files) => files[f].split('</g>')[1]!.match(/M/g)!.length
    for (const f of ['wordmark.svg', 'wordmark-on-colour.svg', 'wordmark-white.svg', 'wordmark-calm.svg'] as const) expect(shapes(f), f).toBe(16)
    for (const f of ['short.svg', 'short-on-colour.svg'] as const) expect(shapes(f), f).toBe(11)
  })
  it('the files with a line keep the name and its line, and the quiet one never says the other (D420)', () => {
    const shapes = (f: keyof typeof files) => lineIn(files[f], f).match(/M/g)!.length
    for (const f of ['wordmark-line.svg', 'wordmark-line-on-colour.svg', 'wordmark-line-white.svg'] as const) expect([shapes(f), lineIn(files[f], f)], f).toEqual([7, lineIn(files['wordmark-line.svg'], f)])
    for (const f of ['wordmark-calm-line.svg', 'wordmark-calm-line-white.svg'] as const) expect(shapes(f), f).toBe(9)
    expect(() => lineIn(files['wordmark.svg'], 'a')).toThrow('two paths')
  })
  it('every icon the manifest and the head ask for is there at its size, and is this drawing', async () => {
    expect(Object.keys(icons).sort()).toEqual(['apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'])
    for (const [name, { size, text }] of Object.entries(icons)) expect(await apart(read(`public/icons/${name}`), text, size), name).toBeLessThan(1.5)
    const ico = read('public/favicon.ico')
    expect([0, 1, 2].map(i => ico[6 + 16 * i])).toEqual(TAB_SIZES)
    for (const [i, size] of TAB_SIZES.entries()) {
      const at = ico.readUInt32LE(6 + 16 * i + 12)
      expect(await apart(ico.subarray(at, at + ico.readUInt32LE(6 + 16 * i + 8)), tabIcon, size), `favicon ${size}`).toBeLessThan(8)
    }
  })
  it('the mark stays inside the circle Android may cut the maskable icon to', () => {
    const m = BRAND_MARK.full
    // The two ends that reach furthest: the G's bottom left, and the pin's round head
    const [, r] = m.letter.match(/A([\d.]+)/)!
    const [, right, middle] = m.letter.match(/ 0 1 0 ([\d.]+) ([\d.]+)H/)!
    const letter = Math.hypot(Number(right) - Number(r) - 256, Number(middle) - 256) + Number(r)
    const [, lx, ly, round, rx, ry] = m.pin.match(/([\d.]+) ([\d.]+)A([\d.]+) [\d.]+ 0 1 1 ([\d.]+) ([\d.]+)/)!
    const pin = Math.hypot((Number(lx) + Number(rx)) / 2 - 256, (Number(ly) + Number(ry)) / 2 - 256) + Number(round)
    expect(Math.max(letter, pin) * MASKABLE_SCALE).toBeLessThan(0.4 * 512)
  })
})

describe('the wordmark\'s two lines', () => {
  it('breaks a name where the lines come out most even, and keeps every word', () => {
    expect(nameLines(siteBrand({}).name)).toEqual(['Show Up', 'And Go'])
    expect(nameLines('Harbour Days Out')).toEqual(['Harbour', 'Days Out'])
    expect(nameLines('Harbour')).toEqual(['Harbour'])
    expect(nameLines('A Weekend Together').join(' ')).toBe('A Weekend Together')
  })
  it('the header draws the name from the settings', () => {
    const vue = read('layers/themes/app/components/SiteWordmark.vue').toString()
    expect(vue).toContain('} = useSiteBrand()')
    expect(vue).toContain('nameLines(name)')
    expect(read('layers/themes/app/layouts/guest.vue').toString()).toContain('<SiteWordmark ')
  })
})
