import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BRAND_MARK } from '../../../layers/themes/shared/utils/brandMark'
import { nameLines, siteBrand } from '../../../layers/themes/shared/utils/siteBrand'
import { files, MASKABLE_SCALE } from '../../../scripts/brand-icons.mjs'

/** The logo has one drawing (#870, D355): the header, the icons and the files all come from brandMark.ts */
const root = join(__dirname, '../../..')
const read = (f: string) => readFileSync(join(root, f))
const pngSize = (b: Buffer) => [b.readUInt32BE(16), b.readUInt32BE(20)]

describe('the logo', () => {
  it('the files are drawn from brandMark.ts and the tokens: run node scripts/brand-icons.mjs after a change', () => {
    for (const [name, svg] of Object.entries(files)) expect(read(`layers/themes/design/logo/${name}`).toString(), name).toBe(svg)
  })
  it('the calm mark has no exclamation, and one colour', () => {
    expect(BRAND_MARK.calm.bang).toBe('')
    expect(new Set([...files['mark-calm.svg'].matchAll(/#[0-9a-f]{6}/g)].map(m => m[0])).size).toBe(1)
    expect(BRAND_MARK.full.bang && BRAND_MARK.small.bang).toBeTruthy()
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
    // Each head's middle, then as far again as the outside of its shoulders
    const people = [...m.heads.matchAll(/M([\d.]+) ([\d.]+)a([\d.]+)/g)].map(h => Math.hypot(Number(h[1]) + Number(h[3]) - 256, Number(h[2]) - 256) + Number(m.shoulders.match(/A([\d.]+)/)![1]) + m.stroke / 2)
    // The exclamation's top: where its rounded end starts, less that end's radius
    const [, top, round] = m.bang.match(/L[\d.]+ ([\d.]+)A([\d.]+)/)!
    expect(people).toHaveLength(5)
    expect(Math.max(...people, 256 - (Number(top) - Number(round))) * MASKABLE_SCALE).toBeLessThan(0.4 * 512)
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
    expect(read('layers/themes/app/layouts/guest.vue').toString()).toContain('<SiteWordmark />')
  })
})
