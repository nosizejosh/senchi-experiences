import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import seed from '../../../seeds/themes.json'
import { bookableBlockers, canonical, contrastPairs, recordToRow, rowToRecord, statusOrBundleChanged, THEME_FONTS, themeChanges, themeProblems, themeRecordSchema, withStartDay, type ThemeRecord } from '../../../layers/themes/shared/utils/themeRules'

/**
 * System → Themes (#124, D121): the rules a theme must pass before it is
 * published from the back office, the same ones the seed test holds the
 * repository to.
 */

/** A seed record as the seed loader writes the row (scripts/seed-catalogue.mjs), read back by the editor's own rowToRecord() */
type SeedTheme = Record<string, unknown> & { slug: string }
function toRecord(t: SeedTheme): ThemeRecord {
  const { slug: _s, name, status, order, booking, startDay, groupSize, policyPreset, defaultBundle, addOns, upsell, tokens, photoSet, ...own } = t
  return rowToRecord({
    name: name as string, status: status as string, sortOrder: (order as number) ?? 0, bookingMode: (booking as string) ?? null,
    policyPresetSlug: (policyPreset as string) ?? null, startDay: (startDay as number) ?? 6, groupSize: groupSize ?? null, defaultBundle: defaultBundle ?? [], addOns: (addOns as string[]) ?? [],
    upsell: upsell ?? null, tokens: tokens ?? {}, photoSet: (photoSet as string) ?? null, content: own
  })
}
const themes = (seed as unknown as { themes: SeedTheme[] }).themes
const seeded = (slug: string) => structuredClone(toRecord(themes.find(t => t.slug === slug)!))
const lake = () => seeded('lake-day-out')

describe('how a group\'s split is paid, per occasion (#548, D192)', () => {
  const row = { name: 'Lake day-out', status: 'bookable', sortOrder: 1, bookingMode: 'instant', policyPresetSlug: 'day-trip', startDay: 6, groupSize: { min: 1, max: 12 }, defaultBundle: [], addOns: [], upsell: null, tokens: {}, photoSet: null, content: {} }
  it('all at once is the default and leaves no key, so it never shows as a change', () => {
    const live = rowToRecord({ ...row, splitPays: null })
    expect('splitPays' in live).toBe(false)
    expect(themeChanges(live, rowToRecord(row))).toEqual([])
  })
  it('deposit round-trips through the row, passes the schema and shows as a change', () => {
    const live = rowToRecord({ ...row, splitPays: null })
    const next = { ...live, splitPays: 'deposit' as const }
    expect(themeRecordSchema.safeParse({ ...lake(), splitPays: 'deposit' }).success).toBe(true)
    expect(recordToRow(next).splitPays).toBe('deposit')
    expect(rowToRecord({ ...row, splitPays: 'deposit' }).splitPays).toBe('deposit')
    expect(themeChanges(live, next)).toEqual(['How a split is paid'])
    expect(themeRecordSchema.safeParse({ ...lake(), splitPays: 'weekly' }).success).toBe(false)
  })
})

describe('an occasion\'s own first day (#679, D296)', () => {
  it('round-trips through the row, and a change says both days', () => {
    const live = lake()
    expect(live.startDay).toBe(6)
    const next = { ...live, startDay: 0 }
    expect(recordToRow(next).startDay).toBe(0)
    expect(themeChanges(live, next)).toEqual(['First day: Saturday → Sunday'])
    expect(themeProblems(next)).toEqual([])
  })
  it('refuses anything that isn\'t a weekday, under Status', () => {
    for (const startDay of [7, -1, 2.5, '2']) expect(themeProblems({ ...lake(), startDay })[0]?.section).toBe('status')
  })
  it('a draft or version from before keeps the live day, so publishing it changes nothing', () => {
    const { startDay: _none, ...old } = seeded('business-trip')
    expect(themeRecordSchema.safeParse(old).success).toBe(true)
    expect(withStartDay(old as ThemeRecord, { startDay: 2 }).startDay).toBe(2)
    expect(themeChanges(seeded('business-trip'), withStartDay(old as ThemeRecord, { startDay: 2 }))).toEqual([])
    expect(withStartDay({ ...lake(), startDay: 0 }, { startDay: 2 }).startDay).toBe(0)
  })
})

describe('theme rules (#124)', () => {
  it.each(themes.map(t => [t.slug, t]))('the seeded %s passes every rule, so it can be edited and published as it is', (_slug, t) => {
    expect(themeRecordSchema.safeParse(toRecord(t)).error?.issues ?? []).toEqual([])
    expect(themeProblems(toRecord(t))).toEqual([])
  })

  it('the fonts are exactly the self-hosted list in layers/themes/nuxt.config.ts', () => {
    const config = readFileSync(join(__dirname, '../../../layers/themes/nuxt.config.ts'), 'utf8')
    const hosted = [...config.matchAll(/\{ name: '([^']+)'/g)].map(m => m[1]).sort()
    expect([...THEME_FONTS].sort()).toEqual(hosted)
  })

  it('a font that isn\'t self-hosted is refused', () => {
    const r = lake()
    ;(r.tokens as Record<string, string>).headingFont = 'Comic Sans MS'
    expect(themeProblems(r).some(p => p.section === 'look')).toBe(true)
  })

  it('a pale accent fails contrast, naming the pair and its ratio', () => {
    const r = lake()
    r.tokens.accent = '#2F9BD8'
    expect(contrastPairs(r.tokens).filter(p => !p.passes).map(p => `${p.pair} ${p.ratio}`)).toEqual(['Button label on accent 3.1', 'Accent on background 2.9'])
    expect(themeProblems(r)).toEqual([
      { section: 'look', message: 'Button label on accent is 3.1:1; it needs 4.5:1' },
      { section: 'look', message: 'Accent on background is 2.9:1; it needs 4.5:1' }
    ])
  })

  it('a price in the wording is refused (prices come from partner rates, D35)', () => {
    const r = lake()
    r.content.tagline = 'A day on the Volta from GH₵ 450'
    expect(themeProblems(r)).toContainEqual({ section: 'wording', message: 'Remove prices from the wording; prices come from partner rates' })
  })

  it('Funeral weekend keeps its careful wording and practical extras', () => {
    const r = seeded('funeral-weekend')
    const avoided = (r.content.wording as { avoid: string[] }).avoid[0]!
    r.content.tagline = `A ${avoided} weekend for the family`
    r.upsell = { ...r.upsell!, offers: true }
    const messages = themeProblems(r).map(p => p.message)
    expect(messages).toContain(`This theme avoids the word "${avoided}"`)
    expect(messages).toContain('This theme offers practical extras only: turn upsell offers off')
  })

  it('a hero photo needs a safe address and words; a clip needs a photo', () => {
    const r = lake()
    r.content.media = { photo: { src: 'javascript:alert(1)', alt: 'A boat' } }
    expect(themeProblems(r).map(p => p.section)).toContain('photos')
    r.content.media = { clip: { src: '/media/lake/clip.mp4', seconds: 6 } }
    expect(themeProblems(r)).toContainEqual({ section: 'photos', message: 'A clip needs a hero photo to start from' })
    r.content.media = { photo: { src: '/media/lake/hero.jpg', alt: 'A boat on the Volta' } }
    expect(themeProblems(r)).toEqual([])
  })

  it('an interest list needs its sign-up wording; bookable needs a bundle', () => {
    const r = lake()
    r.status = 'interest'
    delete r.content.interest
    expect(themeProblems(r)).toContainEqual({ section: 'status', message: 'An interest list needs its button text and consent wording' })
    const b = lake()
    b.defaultBundle = []
    expect(themeProblems(b)).toContainEqual({ section: 'bundle', message: 'Bookable needs at least one item in the default bundle' })
  })

  it('bookable only when every bundle item is published (D121)', () => {
    const r = lake()
    const all = new Set(r.defaultBundle.map(b => b.product))
    expect(bookableBlockers(r, all, all)).toEqual([])
    const blockers = bookableBlockers(r, new Set(['dodi-island-cruise']), new Set(['dodi-island-cruise', 'afrikiko-riverside-lunch']))
    expect(blockers).toEqual([
      { product: 'transfer-accra-return', label: 'Return transfer from Accra', reason: 'no such product in any catalogue' },
      { product: 'afrikiko-riverside-lunch', label: 'Riverside lunch', reason: 'not published in Catalogue yet' }
    ])
    expect(bookableBlockers({ ...r, status: 'interest' }, new Set(), new Set())).toEqual([])
  })

  it('the database\'s key order is never a change (jsonb reorders keys; the editor\'s record doesn\'t)', () => {
    const live = lake()
    const reordered = { ...live, defaultBundle: live.defaultBundle.map(b => Object.fromEntries(Object.entries(b).reverse()) as typeof b) }
    expect(canonical(reordered.defaultBundle)).toBe(canonical(live.defaultBundle))
    expect(statusOrBundleChanged(live, reordered)).toBe(false)
    expect(themeChanges(live, reordered)).toEqual([])
    expect(statusOrBundleChanged(live, { ...live, defaultBundle: live.defaultBundle.slice(1) })).toBe(true)
  })

  it('lists what changed for the review and the audit log', () => {
    const live = lake()
    const next = lake()
    next.content.tagline = 'A day on the Volta, home in Accra by dark.'
    next.status = 'hidden'
    next.tokens.accent = '#0B5E94'
    expect(themeChanges(live, next)).toEqual(['Status: bookable → hidden', 'Look: accent #0E6BA8 → #0B5E94', 'Tagline'])
    expect(themeChanges(live, lake())).toEqual([])
  })

  it('refuses anything that isn\'t a theme record', () => {
    expect(themeProblems(null).length).toBeGreaterThan(0)
    expect(themeProblems({ ...lake(), tokens: { ...lake().tokens, extra: 'x' } }).length).toBeGreaterThan(0)
  })
})
