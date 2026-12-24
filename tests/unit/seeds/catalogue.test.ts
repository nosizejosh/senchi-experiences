/**
 * Policy presets (#24) and launch partners (#23) seeds: shape, the D9 rule
 * that no guest refund beats what the partner lets us recover, and that every
 * product, partner, add-on and preset a theme names exists.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { PARTNER_TYPES } from '../../../layers/catalogue/shared/utils/partnerTypes'

const read = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../seeds', name), 'utf8'))
const themes = read('themes.json').themes as any[]
const presetsFile = read('policy-presets.json')
const partnersFile = read('partners.json')

const tier = z.object({ minDaysBefore: z.number().int().min(0), refundPercent: z.number().int().min(0).max(100) })
const preset = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(2),
  depositPercent: z.number().int().min(1).max(100),
  balanceDaysBefore: z.number().int().min(0).nullable(),
  refundTiers: z.array(tier),
  freeDateChanges: z.number().int().min(0),
  usesPartnerTerms: z.boolean(),
  wording: z.record(z.string(), z.string().min(10))
}).strict()

const product = z.object({
  key: z.string().regex(/^[a-z0-9-]+$/),
  kind: z.enum(['experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on']),
  name: z.string().min(3),
  priceBasis: z.enum(['per_person', 'group', 'car', 'night']),
  bookingMode: z.enum(['instant', 'on_request', 'quote']),
  needsLicence: z.boolean().optional(),
  netRatePesewas: z.number().int().min(0).nullable(),
  estimateSource: z.string().min(10),
  meetingPoint: z.string().optional(),
  durationMinutes: z.number().int().positive().optional(),
  // Where it happens (#131, D182): the travel times from a starting place
  place: z.object({
    lat: z.number().min(4.5).max(11.2),
    lng: z.number().min(-3.3).max(1.2),
    note: z.string().min(3)
  }).strict().optional()
}).strict()

const partner = z.object({
  key: z.string().regex(/^[a-z0-9-]+$/),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}$/),
  name: z.string().min(2),
  partnerType: z.enum(PARTNER_TYPES),
  placeholder: z.boolean(),
  products: z.array(product).min(1)
}).strict()

const presets = presetsFile.presets as z.infer<typeof preset>[]
const partners = partnersFile.partners as z.infer<typeof partner>[]
const products = partners.flatMap(p => p.products.map(x => ({ ...x, partnerKey: p.key, partnerType: p.partnerType })))

/** Percentage that applies at `days` notice: the tier with the largest minDaysBefore not above it */
const at = <T extends { minDaysBefore: number }>(tiers: T[], days: number) =>
  [...tiers].sort((a, b) => b.minDaysBefore - a.minDaysBefore).find(t => days >= t.minDaysBefore)

describe('product places (#131)', () => {
  it('every experience, meal and day pass has a place in Ghana; transfers and add-ons have none', () => {
    for (const x of products) {
      if (x.kind === 'transfer' || x.kind === 'add_on') expect(x.place, x.key).toBeUndefined()
      else if (['experience', 'meal', 'day_pass'].includes(x.kind)) expect(x.place, x.key).toBeDefined()
    }
  })
})

describe('policy presets seed (#24)', () => {
  it('has the five presets of the PRD', () => {
    expect(presets.map(p => p.slug).sort()).toEqual(['day-trip', 'group-stay', 'partner-run', 'standard', 'team-quote'])
  })

  it.each(presets.map(p => [p.slug, p]))('%s has a valid shape', (_slug, p) => {
    expect(() => preset.parse(p)).not.toThrow()
  })

  it.each(presets.map(p => [p.slug, p]))('%s: a balance date exactly when it takes a deposit', (_slug, p) => {
    expect(p.balanceDaysBefore === null).toBe(p.depositPercent === 100)
  })

  it('matches the PRD and D14 terms', () => {
    const bySlug = Object.fromEntries(presets.map(p => [p.slug, p]))
    expect([bySlug['day-trip']!.depositPercent, bySlug['standard']!.depositPercent, bySlug['team-quote']!.depositPercent, bySlug['group-stay']!.depositPercent]).toEqual([100, 30, 50, 50])
    expect([bySlug['standard']!.balanceDaysBefore, bySlug['team-quote']!.balanceDaysBefore, bySlug['group-stay']!.balanceDaysBefore]).toEqual([7, 7, 2])
    expect(bySlug['group-stay']!.freeDateChanges).toBe(1)
    expect(bySlug['partner-run']!.usesPartnerTerms).toBe(true)
    expect(bySlug['partner-run']!.refundTiers).toEqual([])
  })

  it('no preset refunds more than the D9 partner scale lets us recover, at any notice from 0 to 60 days', () => {
    const scale = partnersFile.agreement.cancellationScale as { minDaysBefore: number, partnerKeepsPercent: number }[]
    for (const p of presets.filter(x => !x.usesPartnerTerms)) {
      expect(p.refundTiers.length).toBeGreaterThan(0)
      for (let days = 0; days <= 60; days++) {
        const refund = at(p.refundTiers, days)?.refundPercent ?? 0
        const keeps = at(scale, days)?.partnerKeepsPercent ?? 100
        expect(refund, `${p.slug} at ${days} days`).toBeLessThanOrEqual(100 - keeps)
      }
    }
  })
})

describe('launch partners seed (#23)', () => {
  it('has Senchi Retreat as the host and the five D3 partners', () => {
    expect(partnersFile.host).toEqual({ slug: 'senchi', name: 'Senchi Retreat' })
    expect(partners.map(p => p.key).sort()).toEqual(['afrikiko-riverfront', 'dodi-world', 'driver', 'partner-lodge', 'resort-day-pass'])
  })

  it.each(partners.map(p => [p.key, p]))('%s has a valid shape', (_key, p) => {
    expect(() => partner.parse(p)).not.toThrow()
  })

  it('keys and slugs are unique', () => {
    const uniq = (xs: string[]) => new Set(xs).size === xs.length
    expect(uniq(partners.map(p => p.slug))).toBe(true)
    expect(uniq(products.map(p => p.key))).toBe(true)
  })

  it('agreement defaults follow D8 and D9', () => {
    const a = partnersFile.agreement
    // The time to answer is the host's window (D271) until a partner's own hours are set (#677, D280)
    expect(a).not.toHaveProperty('confirmationWindowHours')
    expect(a.guestDataDays).toBe(30)
    expect(a.cancellationScale).toEqual([
      { minDaysBefore: 14, partnerKeepsPercent: 0 },
      { minDaysBefore: 7, partnerKeepsPercent: 50 },
      { minDaysBefore: 0, partnerKeepsPercent: 100 }
    ])
  })

  it('water products need the operator licence on file (D7)', () => {
    for (const p of products.filter(x => x.partnerType === 'cruise')) expect(p.needsLicence, p.key).toBe(true)
  })

  it('every theme bundle item exists, with the same partner', () => {
    for (const t of themes) {
      for (const item of t.defaultBundle ?? []) {
        const found = products.find(p => p.key === item.product)
        expect(found, `${t.slug}: ${item.product}`).toBeDefined()
        expect(found!.partnerKey, `${t.slug}: ${item.product}`).toBe(item.partner)
      }
    }
  })

  it('every theme add-on is a product, or listed as waiting for a partner', () => {
    const waiting = new Set(partnersFile.addOnsWithoutPartner as string[])
    for (const t of themes) {
      for (const key of t.addOns ?? []) {
        expect(products.some(p => p.key === key) || waiting.has(key), `${t.slug}: ${key}`).toBe(true)
      }
    }
  })

  it('no theme\'s wording promises an add-on that is waiting for a partner (#94)', () => {
    const words: Record<string, RegExp> = { 'photographer': /photograph/i, 'branded-banner': /banner/i, 'food-trays': /food.?trays?/i, 'laundry': /laundry/i }
    for (const key of partnersFile.addOnsWithoutPartner as string[]) {
      expect(words[key], `say what words mean ${key}`).toBeDefined()
      for (const t of themes) {
        const { addOns: _a, upsell: _u, ...said } = t
        expect(JSON.stringify(said), `${t.slug}: ${key}`).not.toMatch(words[key]!)
      }
    }
  })

  it('every theme preset exists', () => {
    const slugs = new Set(presets.map(p => p.slug))
    for (const t of themes.filter(x => x.policyPreset)) expect(slugs.has(t.policyPreset), t.slug).toBe(true)
  })
})
