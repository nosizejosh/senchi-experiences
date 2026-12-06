import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import seed from '../../../seeds/themes.json'

/**
 * seeds/themes.json (#20): the ten launch themes (D2, PRD "Themes at launch").
 * Guards the shape, the launch line-up, colour contrast (TRD: WCAG AA for
 * every token pair), the no-prices rule and the Funeral weekend wording rules.
 */
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/)
const tokens = z.object({
  background: hex, surface: hex, ink: hex, accent: hex, accentInk: hex,
  headingFont: z.string().min(2), bodyFont: z.string().min(2), radius: z.string().regex(/^\d+(\.\d+)?rem$/),
  // How its pages move (#113, D95)
  motion: z.enum(['lively', 'easy', 'crisp', 'still'])
})
const faq = z.object({ q: z.string().min(5), a: z.string().min(20) })
const bundleItem = z.object({
  product: z.string().regex(/^[a-z0-9-]+$/), partner: z.string().regex(/^[a-z0-9-]+$/), label: z.string().min(3),
  booking: z.enum(['instant', 'on_request', 'quote']), optional: z.boolean().optional(), quantity: z.number().int().positive().optional()
})
const base = {
  slug: z.string().regex(/^[a-z0-9-]+$/), name: z.string().min(3), order: z.number().int().positive(),
  tagline: z.string().min(10).max(80), summary: z.string().min(40).max(260), intro: z.string().min(40),
  tokens, photoSet: z.string(), faqs: z.array(faq).min(1),
  seo: z.object({ title: z.string().min(10).max(70), description: z.string().min(50).max(170) })
}
const bookable = z.object({
  ...base,
  status: z.literal('bookable'),
  booking: z.enum(['instant', 'on_request', 'quote', 'mixed']),
  groupSize: z.object({ min: z.number().int().positive(), max: z.number().int().positive(), aboveMaxBy: z.literal('quote').optional() }),
  policyPreset: z.enum(['day-trip', 'standard', 'team-quote', 'group-stay']),
  defaultBundle: z.array(bundleItem).min(1),
  addOns: z.array(z.string()),
  upsell: z.object({ offers: z.boolean() }).passthrough()
}).passthrough()
const interest = z.object({
  ...base,
  status: z.literal('interest'),
  needs: z.array(z.string()).min(1),
  interest: z.object({ cta: z.string().min(3), consentText: z.string().min(20) })
}).passthrough()
const theme = z.discriminatedUnion('status', [bookable, interest])

function luminance(h: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

const themes = (seed as any).themes as any[]

describe('seeds/themes.json (#20, D2)', () => {
  it('every record has the right shape', () => {
    for (const t of themes) {
      const r = theme.safeParse(t)
      expect(r.success, `${t.slug}: ${r.success ? '' : r.error.message}`).toBe(true)
    }
  })

  it('has the D2 line-up plus the Stays door\'s trip (D44): eight bookable, three interest-list', () => {
    const by = (s: string) => themes.filter(t => t.status === s).map(t => t.slug).sort()
    expect(by('bookable')).toEqual(['anniversary-or-birthday', 'business-trip', 'funeral-weekend', 'graduation', 'lake-day-out', 'romantic-weekend', 'stay-by-the-volta', 'team-day-out'])
    expect(by('interest')).toEqual(['diaspora-homecoming', 'honeymoon', 'wellness-reset'])
    expect(new Set(themes.map(t => t.slug)).size).toBe(11)
    expect(themes.map(t => t.order).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
  })

  it('every colour pair meets WCAG AA (4.5:1)', () => {
    for (const t of themes) {
      const k = t.tokens
      for (const [fg, bg, pair] of [[k.ink, k.background, 'ink/background'], [k.ink, k.surface, 'ink/surface'], [k.accentInk, k.accent, 'accentInk/accent'], [k.accent, k.background, 'accent/background']]) {
        expect(contrast(fg, bg), `${t.slug} ${pair}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('uses at most two font families per theme', () => {
    for (const t of themes) expect(new Set([t.tokens.headingFont, t.tokens.bodyFont]).size).toBeLessThanOrEqual(2)
  })

  it('never contains a price (prices come from partner rates)', () => {
    const text = JSON.stringify(seed)
    expect(text).not.toMatch(/"(price|amount|pesewas|rate)"\s*:/i)
    expect(text).not.toMatch(/GH₵\s?\d|\d[\d,.]*\s?(cedis|GHS)\b/i)
  })

  it('Funeral weekend: no upsells, practical add-ons only, careful wording', () => {
    const f = themes.find(t => t.slug === 'funeral-weekend')!
    expect(f.upsell.offers).toBe(false)
    for (const a of f.addOns) expect(f.upsell.practicalOnly).toContain(a)
    const copy = [f.name, f.tagline, f.summary, f.intro, ...f.faqs.flatMap((q: any) => [q.q, q.a])].join(' ').toLowerCase()
    for (const word of f.wording.avoid as string[]) {
      // whole words ("fun" must not match "funeral"); punctuation as-is
      const pattern = /^\w/.test(word) ? new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i') : null
      if (pattern) expect(copy, `contains "${word}"`).not.toMatch(pattern)
      else expect(copy, `contains "${word}"`).not.toContain(word)
    }
  })
})
