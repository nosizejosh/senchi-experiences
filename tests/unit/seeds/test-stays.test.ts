import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { guestPricePesewas } from '../../../layers/catalogue/shared/utils/pricing'
import { cleanPhotos } from '../../../layers/catalogue/shared/utils/photosCheck'

const file = JSON.parse(readFileSync(join(__dirname, '../../../seeds/test-stays.json'), 'utf8'))
const stock = JSON.parse(readFileSync(join(__dirname, '../../../seeds/stock-photos.json'), 'utf8'))

describe('seeds/test-stays.json (#203)', () => {
  it('names every lodge as a test so nobody mistakes it for a partner', () => {
    for (const l of file.lodges) {
      expect(l.name.startsWith('Test lodge: ')).toBe(true)
      expect(l.slug.startsWith('test-')).toBe(true)
      expect(l.product.slug.startsWith('test-')).toBe(true)
      expect(l.product.description).toMatch(/Test data\.$/)
    }
  })

  it('stores the pricing engine\'s guest price, never a hand-typed one (D35)', () => {
    for (const l of file.lodges) {
      const p = l.product
      expect(p.guestPricePesewas, p.slug).toBe(guestPricePesewas({ rateBasis: 'net_rate', netRatePesewas: p.netRatePesewas, publicPricePesewas: null, markupPercent: p.markupPercent } as never))
    }
  })

  it('has photos the back office would accept, and stops on the same day as the stock photos', () => {
    for (const l of file.lodges) expect('photos' in cleanPhotos(l.product.photos)).toBe(true)
    expect(file.stockUntil).toBe(stock.stockUntil)
  })

  it('gives each stay a room size, so the quote can price it', () => {
    for (const l of file.lodges) {
      expect(l.product.priceBasis).toBe('night')
      expect(l.product.maxGuests).toBeGreaterThan(0)
    }
  })

  it('marks Senchi\'s own units as test listings priced by the engine, all at one place (#207)', () => {
    for (const u of file.hostUnits) {
      expect(u.slug.startsWith('senchi-')).toBe(true)
      expect(u.description).toMatch(/Test listing; opens 2028\.$/)
      expect(u.guestPricePesewas, u.slug).toBe(guestPricePesewas({ rateBasis: 'net_rate', netRatePesewas: u.netRatePesewas, publicPricePesewas: null, markupPercent: u.markupPercent } as never))
      expect(u.fit.together).toBe('senchi-retreat')
      expect(['light', 'middle', 'treat']).toContain(u.fit.band)
      expect(u.maxGuests).toBeGreaterThan(0)
      expect('photos' in cleanPhotos(u.photos)).toBe(true)
    }
  })

  it('gives every test stay a fit with occasions that exist', () => {
    const themes = JSON.parse(readFileSync(join(__dirname, '../../../seeds/themes.json'), 'utf8')).themes.map((t: { slug: string }) => t.slug)
    for (const p of [...file.lodges.map((l: { product: unknown }) => l.product), ...file.hostUnits] as Array<{ slug: string, fit: { suits: string[] } }>) {
      for (const s of p.fit.suits) expect(themes, `${p.slug}: ${s}`).toContain(s)
    }
  })

  it('F2 and F3 are for couples, so adults only; the family room has cots and the chalet none (#866, D375)', () => {
    const fits = Object.fromEntries([...file.lodges.map((l: { product: unknown }) => l.product), ...file.hostUnits].map((p: { slug: string, fit: { adultsOnly?: boolean, cots?: number } }) => [p.slug, p.fit]))
    expect(Object.keys(fits).filter(k => fits[k].adultsOnly).sort()).toEqual(['senchi-f2', 'senchi-f3'])
    expect([fits['test-lakeside-family-room'].cots, fits['test-hilltop-chalet'].cots]).toEqual([2, 0])
  })

  it('the deck studio sleeps four and suits two; the weekend cabin takes 2 nights from Friday and Saturday (#214, #215)', () => {
    const studio = file.hostUnits.find((u: { slug: string }) => u.slug === 'senchi-f5b')
    expect(studio.maxGuests).toBe(4)
    expect(studio.fit.comfortableFor).toBe(2)
    const cabin = file.lodges.find((l: { slug: string }) => l.slug === 'test-weekend-cabins').product
    expect(cabin.rules.find((r: { daysOfWeek: number[] }) => r.daysOfWeek.includes(6)).minNights).toBe(2)
    expect(cabin.rules.find((r: { daysOfWeek: number[] }) => r.daysOfWeek.includes(0)).minNights).toBeUndefined()
  })
})

describe('photos for the listing grid (#228)', () => {
  const stays = [...file.lodges.map((l: { product: unknown }) => l.product), ...file.hostUnits] as Array<{ slug: string, photos: Array<{ src: string }> }>
  it('gives every test stay two to five photos, none repeated', () => {
    for (const p of stays) {
      expect(p.photos.length, p.slug).toBeGreaterThanOrEqual(2)
      expect(p.photos.length, p.slug).toBeLessThanOrEqual(5)
      expect(new Set(p.photos.map(x => x.src)).size, p.slug).toBe(p.photos.length)
    }
  })
  it('never repeats a photo within a stock-photo product', () => {
    for (const [slug, photos] of Object.entries(stock.photos) as Array<[string, Array<{ src: string }>]>) {
      expect(new Set(photos.map(x => x.src)).size, slug).toBe(photos.length)
      expect('photos' in cleanPhotos(photos)).toBe(true)
    }
  })
})

describe('the test pick-up in seeds/test-stays.json (#540, D262)', () => {
  it('is a made-up driver\'s airport pick-up, priced by the engine', () => {
    for (const d of file.pickups) {
      expect(d.name.startsWith('Test driver: ')).toBe(true)
      expect(d.slug.startsWith('test-')).toBe(true)
      const p = d.product
      expect(p.slug.startsWith('test-')).toBe(true)
      expect(p.description).toMatch(/Test data\.$/)
      expect(p.priceBasis).toBe('car')
      expect(p.maxGuests).toBeGreaterThan(0)
      expect(p.guestPricePesewas, p.slug).toBe(guestPricePesewas({ rateBasis: 'net_rate', netRatePesewas: p.netRatePesewas, publicPricePesewas: null, markupPercent: p.markupPercent } as never))
    }
  })
})
