import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cleanScenes, sceneKind } from '../../../layers/catalogue/shared/utils/scenes'
import { spansOf, turned, within } from '../../../layers/catalogue/app/lib/lookGl'

const one = { name: 'The top deck', src: 'https://example.com/a.jpg', alt: 'Chairs under a canopy', spread: 360 }
const errorOf = (s: unknown) => { const r = cleanScenes(s); return 'error' in r ? r.error : null }

describe('places to look around (#137)', () => {
  it('keeps a good one, and drops an empty credit', () => expect(cleanScenes([{ ...one, credit: ' ' }])).toEqual({ scenes: [one] }))
  it('refuses the rest in words', () => {
    expect(errorOf('x')).toBe('Places to look around must be a list')
    expect(errorOf([{ ...one, name: 'ab' }])).toBe('Place 1: name it in 3 to 40 characters')
    expect(errorOf([{ ...one, src: 'http://example.com/a.jpg' }])).toBe('Place 1: use a full https:// link')
    expect(errorOf([{ ...one, spread: 270 }])).toBe('Place 1: choose what kind of photo it is')
    expect(errorOf([one, one])).toBe('Place 2 is already in the list')
    expect(errorOf(Array.from({ length: 7 }, (_, i) => ({ ...one, src: `https://example.com/${i}.jpg` })))).toBe('Up to 6 places to look around')
  })
  it('never calls a wide photo a 360 one', () => expect([360, 180, 100].map(sceneKind)).toEqual(['360°', 'Panorama', 'Wide photo']))
  it('the seeded places pass, and none claims to be a 360 photo', () => {
    const stock = JSON.parse(readFileSync(join(__dirname, '../../../seeds/stock-photos.json'), 'utf8'))
    for (const [slug, scenes] of Object.entries(stock.scenes) as [string, { spread: number }[]][]) {
      expect(errorOf(scenes), slug).toBeNull()
      for (const s of scenes) expect(s.spread, slug).toBe(100)
    }
  })
})

describe('turning round in one', () => {
  const phone = { width: 390, height: 700 }
  it('a 360 photo reaches all the way; a wide one keeps its shape', () => {
    expect(spansOf(360, 4096, 2048)).toEqual({ across: 360, down: 180 })
    expect(spansOf(100, 1500, 1000).down).toBeCloseTo(66.67, 1)
  })
  it('goes round and round in a 360 photo, and stops at a wide one\'s edges', () => {
    expect(within({ yaw: 190, pitch: 0, fov: 70 }, { across: 360, down: 180 }, phone).yaw).toBe(-170)
    const edge = within({ yaw: 500, pitch: 90, fov: 70 }, { across: 100, down: 66 }, phone)
    expect(edge.fov).toBe(66)
    expect(edge.pitch).toBe(0)
    expect(edge.yaw).toBeGreaterThan(20)
    expect(edge.yaw).toBeLessThan(50)
  })
  it('looks the way it is told: ahead, right, up', () => {
    const ahead = (y: number, p: number) => turned(y, p).slice(6).map(v => Math.round(-v * 1000) / 1000 + 0)
    expect(ahead(0, 0)).toEqual([0, 0, -1])
    expect(ahead(90, 0)).toEqual([1, 0, 0])
    expect(ahead(0, 90)).toEqual([0, 1, 0])
  })
  it('stays a pure turn at any angle: no stretch, no mirror', () => {
    const m = turned(37, -21)
    const c = (i: number) => m.slice(i * 3, i * 3 + 3) as [number, number, number]
    const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0)
    for (const i of [0, 1, 2]) expect(dot(c(i), c(i))).toBeCloseTo(1)
    const [a, b, z] = [c(0), c(1), c(2)]
    expect([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]].map((v, i) => Math.abs(v - z[i]!) < 1e-9)).toEqual([true, true, true])
  })
})
