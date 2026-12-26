import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BRAND_MARK } from '../../../layers/themes/shared/utils/brandMark'
import { nameLines, siteBrand } from '../../../layers/themes/shared/utils/siteBrand'
import { files, MASKABLE_SCALE } from '../../../scripts/brand-icons.mjs'

/** The logo has one drawing (#870, #917, D355, D385): the header, the icons and the files all come from brandMark.ts */
const root = join(__dirname, '../../..')
const read = (f: string) => readFileSync(join(root, f))
const pngSize = (b: Buffer) => [b.readUInt32BE(16), b.readUInt32BE(20)]

describe('the logo', () => {
  it('the files are drawn from brandMark.ts and the tokens: run node scripts/brand-icons.mjs after a change', () => {
    for (const [name, svg] of Object.entries(files)) expect(read(`layers/themes/design/logo/${name}`).toString(), name).toBe(svg)
  })
  it('the calm mark is the G alone, in one colour', () => {
    expect(BRAND_MARK.calm.pin + BRAND_MARK.calm.dot).toBe('')
    for (const f of ['mark-calm.svg', 'wordmark-calm.svg'] as const) expect(new Set([...files[f].matchAll(/#[0-9a-f]{6}/g)].map(m => m[0])).size, f).toBe(1)
    for (const m of [BRAND_MARK.full, BRAND_MARK.small]) expect(m.letter && m.pin && m.dot).toBeTruthy()
  })
  it('the wordmark files keep the name in outlines beside the mark', () => {
    // Show Up And Go is eleven letters and ShowUpGo eight; o, p, d and A have a hole of their own
    const shapes = (f: keyof typeof files) => files[f].split('</g>')[1]!.match(/M/g)!.length
    for (const f of ['wordmark.svg', 'wordmark-on-colour.svg', 'wordmark-calm.svg'] as const) expect(shapes(f), f).toBe(16)
    for (const f of ['short.svg', 'short-on-colour.svg'] as const) expect(shapes(f), f).toBe(11)
  })
  it('every icon the manifest and the head ask for is there at its size', () => {
    expect(pngSize(read('public/icons/icon-192.png'))).toEqual([192, 192])
    expect(pngSize(read('public/icons/icon-512.png'))).toEqual([512, 512])
    expect(pngSize(read('public/icons/icon-maskable-512.png'))).toEqual([512, 512])
    expect(pngSize(read('public/icons/apple-touch-icon.png'))).toEqual([180, 180])
    const ico = read('public/favicon.ico')
    expect([0, 1, 2].map(i => ico[6 + 16 * i])).toEqual([16, 32, 48])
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
    expect(vue).toContain('nameLines(useSiteBrand().name)')
    expect(read('layers/themes/app/layouts/guest.vue').toString()).toContain('<SiteWordmark ')
  })
})
