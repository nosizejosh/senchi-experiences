/**
 * The rules a theme must meet before it is published from System → Themes
 * (#124, D121): its shape, colour contrast (D36, WCAG AA), self-hosted fonts,
 * no prices in its copy, careful wording where the theme asks for it, and
 * safe hero media. The editor shows these as you type; the server runs the
 * same functions before it saves or publishes. Whether the bundle can be
 * sold is checked on the server (it needs the catalogue): bookableBlockers().
 *
 * Shared by the app and the server; tests in tests/unit/themes/theme-rules.test.ts.
 */
// Through the shared util, which turns Zod's eval probe off for the content security policy (D109)
import { z } from '../../../shared/app/utils/zod'
import { startDayOf, WEEKDAYS } from './startDay'
import { cleanThemeMedia } from './themeMedia'
import { contrastRatio, type ThemeTokens } from './themeSkin'

/** The fonts @nuxt/fonts self-hosts (layers/themes/nuxt.config.ts); a test keeps the two in step */
export const THEME_FONTS = ['Plus Jakarta Sans', 'Outfit', 'Inter', 'Cormorant Garamond', 'DM Serif Display', 'Source Serif 4', 'Fraunces'] as const

export const THEME_STATUSES = ['bookable', 'interest', 'hidden'] as const
export type ThemeStatus = (typeof THEME_STATUSES)[number]

const slug = z.string().regex(/^[a-z0-9-]{2,60}$/, 'Use lower-case letters, digits and hyphens')
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Colours are #RRGGBB')
const line = (min: number, max: number) => z.string().trim().min(min).max(max)

export const themeTokensSchema = z.object({
  background: hex, surface: hex, ink: hex, accent: hex, accentInk: hex,
  // Guest pages set body text in the phone's own font (D54), so only the heading font must be self-hosted
  headingFont: z.enum(THEME_FONTS), bodyFont: z.string().regex(/^[A-Za-z0-9 ]{2,40}$/, 'A font name'),
  radius: z.string().regex(/^(0|0\.\d{1,3}|1(\.\d{1,3})?|2)rem$/, 'Corners are 0 to 2rem'),
  motion: z.enum(['lively', 'easy', 'crisp', 'still'])
}).strict()

export const bundleItemSchema = z.object({
  product: slug, partner: slug, label: line(3, 80),
  booking: z.enum(['instant', 'on_request', 'quote']),
  optional: z.boolean().optional(), quantity: z.number().int().min(1).max(50).optional()
}).strict()

const faq = z.object({ q: line(5, 200), a: line(20, 1200) }).strict()

const mediaSchema = z.object({
  photo: z.object({ src: line(1, 600), alt: line(3, 200), credit: line(1, 120).optional() }).strict().nullable().optional(),
  clip: z.object({ src: line(1, 600), seconds: z.number().int().min(2).max(30) }).strict().nullable().optional()
}).strict()

/** Wording and everything else a theme page reads from `content`; theme-specific keys pass through */
export const themeContentSchema = z.object({
  tagline: line(10, 80),
  summary: line(40, 260),
  intro: line(40, 1200),
  faqs: z.array(faq).min(1).max(20),
  seo: z.object({ title: line(10, 70), description: line(50, 170) }).strict(),
  interest: z.object({ cta: line(3, 60), consentText: line(20, 400) }).strict().optional(),
  needs: z.array(line(3, 200)).max(20).optional(),
  media: mediaSchema.optional()
}).passthrough()

/** The whole editable theme, as the editor sends it and as a draft or version stores it */
export const themeRecordSchema = z.object({
  name: line(3, 40),
  status: z.enum(THEME_STATUSES),
  order: z.number().int().min(0).max(999),
  booking: z.enum(['instant', 'on_request', 'quote', 'mixed']).nullable(),
  policyPreset: slug.nullable(),
  /** How a group's split is paid (#548, D192); missing in drafts made before it = all at once */
  splitPays: z.enum(['full', 'deposit']).nullable().optional(),
  /** The weekday its plans start on, 0 Sunday to 6 Saturday (#679, D296); missing in drafts and versions made before it: see withStartDay() */
  startDay: z.number().int().min(0).max(6).optional(),
  groupSize: z.object({ min: z.number().int().min(1).max(500), max: z.number().int().min(1).max(500), aboveMaxBy: z.literal('quote').optional() }).strict().nullable(),
  defaultBundle: z.array(bundleItemSchema).max(12),
  addOns: z.array(slug).max(12),
  upsell: z.object({ offers: z.boolean(), maxAtCheckout: z.number().int().min(0).max(10).optional(), practicalOnly: z.array(slug).max(12).optional() }).strict().nullable(),
  tokens: themeTokensSchema,
  photoSet: slug.nullable(),
  content: themeContentSchema
}).strict()

export type ThemeRecord = z.infer<typeof themeRecordSchema>
export type BundleItem = z.infer<typeof bundleItemSchema>

/** The theme table's columns the editor reads and writes (server/database/schema/catalogue.ts) */
export interface ThemeRowFields {
  name: string
  status: string
  sortOrder: number
  bookingMode: string | null
  policyPresetSlug: string | null
  splitPays?: string | null
  startDay: number
  groupSize: unknown
  defaultBundle: unknown
  addOns: string[] | null
  upsell: unknown
  tokens: unknown
  photoSet: string | null
  content: unknown
}

/** The editable record of a live theme row */
export function rowToRecord(row: ThemeRowFields): ThemeRecord {
  return {
    name: row.name,
    status: row.status as ThemeRecord['status'],
    order: row.sortOrder,
    booking: (row.bookingMode ?? null) as ThemeRecord['booking'],
    policyPreset: row.policyPresetSlug ?? null,
    // Only when set: all at once (the default) leaves the key out, so it never shows as a change (#548)
    ...(row.splitPays === 'deposit' || row.splitPays === 'full' ? { splitPays: row.splitPays } : {}),
    startDay: startDayOf(row.startDay),
    groupSize: (row.groupSize ?? null) as ThemeRecord['groupSize'],
    defaultBundle: (row.defaultBundle ?? []) as ThemeRecord['defaultBundle'],
    addOns: row.addOns ?? [],
    upsell: (row.upsell ?? null) as ThemeRecord['upsell'],
    tokens: row.tokens as ThemeRecord['tokens'],
    photoSet: row.photoSet ?? null,
    content: (row.content ?? {}) as ThemeRecord['content']
  }
}

/**
 * A draft or version made before occasions had their own first day (#679)
 * says none: it keeps the live one, so publishing it never moves the day.
 */
export const withStartDay = <T extends Pick<ThemeRecord, 'startDay'>>(r: T, live: Pick<ThemeRowFields, 'startDay'>): T => r.startDay == null ? { ...r, startDay: startDayOf(live.startDay) } : r

/** The columns a published record writes onto the theme row */
export function recordToRow(r: ThemeRecord) {
  return {
    name: r.name,
    status: r.status,
    sortOrder: r.order,
    bookingMode: r.booking,
    policyPresetSlug: r.policyPreset,
    splitPays: r.splitPays ?? null,
    startDay: startDayOf(r.startDay),
    groupSize: r.groupSize,
    defaultBundle: r.defaultBundle as unknown as Array<Record<string, string>>,
    addOns: r.addOns,
    upsell: r.upsell,
    tokens: r.tokens as unknown as Record<string, string>,
    photoSet: r.photoSet,
    content: r.content as Record<string, unknown>
  }
}

export interface ThemeProblem {
  /** Which editor section it belongs to */
  section: 'wording' | 'photos' | 'look' | 'bundle' | 'addOns' | 'questions' | 'status'
  message: string
}

const SECTION_OF: Record<string, ThemeProblem['section']> = {
  name: 'wording', tagline: 'wording', summary: 'wording', intro: 'wording', content: 'wording',
  media: 'photos', photoSet: 'photos', tokens: 'look',
  defaultBundle: 'bundle', addOns: 'addOns', upsell: 'addOns',
  faqs: 'questions', seo: 'questions',
  status: 'status', order: 'status', booking: 'status', policyPreset: 'status', splitPays: 'status', startDay: 'status', groupSize: 'status', interest: 'status', needs: 'status'
}

/** The four pairs every theme must pass at 4.5:1 (the seed test checks the same) */
export function contrastPairs(t: Pick<ThemeTokens, 'background' | 'surface' | 'ink' | 'accent' | 'accentInk'>) {
  const ok = (v: unknown) => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v)
  const pairs = [
    { pair: 'Text on background', fg: t.ink, bg: t.background },
    { pair: 'Text on surface', fg: t.ink, bg: t.surface },
    { pair: 'Button label on accent', fg: t.accentInk, bg: t.accent },
    { pair: 'Accent on background', fg: t.accent, bg: t.background }
  ]
  return pairs.map((p) => {
    const ratio = ok(p.fg) && ok(p.bg) ? Math.round(contrastRatio(p.fg, p.bg) * 10) / 10 : 0
    return { ...p, ratio, passes: ratio >= 4.5 }
  })
}

/** Every piece of guest-facing copy in a theme, for the wording checks */
function copyOf(r: ThemeRecord): string {
  const c = r.content
  return [r.name, c.tagline, c.summary, c.intro, ...c.faqs.flatMap(f => [f.q, f.a]), c.seo?.title, c.seo?.description, ...r.defaultBundle.map(b => b.label), c.interest?.cta]
    .filter(Boolean).join(' ')
}

/** JSON with object keys sorted, so the database's key order never counts as a change */
export function canonical(v: unknown): string {
  return JSON.stringify(v ?? null, (_k, x) => x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map(k => [k, (x as Record<string, unknown>)[k]]))
    : x)
}

/** Whether publishing `next` over `live` changes the status or the bundle (the D121 check runs only then) */
export function statusOrBundleChanged(live: Pick<ThemeRecord, 'status' | 'defaultBundle'>, next: Pick<ThemeRecord, 'status' | 'defaultBundle'>): boolean {
  return live.status !== next.status || canonical(live.defaultBundle) !== canonical(next.defaultBundle)
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Everything wrong with a theme record, in words, grouped by section. Empty
 * means it may be published (the server adds the bundle check). Accepts any
 * input: shape problems come first and stop the deeper checks.
 */
export function themeProblems(input: unknown): ThemeProblem[] {
  const parsed = themeRecordSchema.safeParse(input)
  if (!parsed.success) {
    return parsed.error.issues.slice(0, 12).map((i) => {
      const keys = i.path.map(String)
      const section = SECTION_OF[keys.find(k => SECTION_OF[k] && k !== 'content') ?? keys[0] ?? ''] ?? 'wording'
      return { section, message: `${keys.join(' › ') || 'Theme'}: ${i.message}` }
    })
  }
  const r = parsed.data
  const out: ThemeProblem[] = []

  for (const p of contrastPairs(r.tokens)) {
    if (!p.passes) out.push({ section: 'look', message: `${p.pair} is ${p.ratio.toFixed(1)}:1; it needs 4.5:1` })
  }

  // No prices in copy: a guest price comes only from the pricing engine (D35)
  const text = JSON.stringify(r)
  if (/"(price|amount|pesewas|rate)"\s*:/i.test(text) || /GH₵\s?\d|\d[\d,.]*\s?(cedis|GHS)\b/i.test(text)) {
    out.push({ section: 'wording', message: 'Remove prices from the wording; prices come from partner rates' })
  }

  // Hero media must survive the same check the page uses
  const m = r.content.media
  if (m?.photo && !cleanThemeMedia(m).photo) out.push({ section: 'photos', message: 'The hero photo must be a /media/… file or an https link, with words describing it' })
  if (m?.clip && !m.photo) out.push({ section: 'photos', message: 'A clip needs a hero photo to start from' })
  else if (m?.clip && !cleanThemeMedia(m).clip) out.push({ section: 'photos', message: 'The clip must be a /media/… file or an https link, 2 to 30 seconds' })

  // Themes that ask for careful wording (Funeral weekend): no avoided words, no upsells, practical add-ons only
  const wording = (r.content as Record<string, unknown>).wording as { avoid?: unknown } | undefined
  const avoid = Array.isArray(wording?.avoid) ? wording.avoid.filter((w): w is string => typeof w === 'string' && w.length > 0) : []
  if (avoid.length) {
    const copy = copyOf(r).toLowerCase()
    for (const w of avoid) {
      const hit = /^\w/.test(w) ? new RegExp(`\\b${escape(w.toLowerCase())}\\b`).test(copy) : copy.includes(w.toLowerCase())
      if (hit) out.push({ section: 'wording', message: `This theme avoids the word "${w}"` })
    }
  }
  if (r.upsell?.practicalOnly) {
    if (r.upsell.offers) out.push({ section: 'addOns', message: 'This theme offers practical extras only: turn upsell offers off' })
    for (const a of r.addOns) if (!r.upsell.practicalOnly.includes(a)) out.push({ section: 'addOns', message: `${a} isn't on this theme's practical list` })
  }

  // What each status needs to make sense on the page
  if (r.status === 'bookable') {
    if (!r.booking || !r.policyPreset || !r.groupSize) out.push({ section: 'status', message: 'Bookable needs a booking mode, a policy and a group size' })
    if (!r.defaultBundle.length) out.push({ section: 'bundle', message: 'Bookable needs at least one item in the default bundle' })
  }
  if (r.status === 'interest' && !r.content.interest) out.push({ section: 'status', message: 'An interest list needs its button text and consent wording' })
  if (r.groupSize && r.groupSize.min > r.groupSize.max) out.push({ section: 'status', message: 'The smallest group is bigger than the largest' })
  if (new Set(r.defaultBundle.map(b => b.product)).size !== r.defaultBundle.length) out.push({ section: 'bundle', message: 'A product is in the bundle twice' })

  return out
}

/** A bundle item that can't be sold yet, and why (from the catalogue) */
export interface BundleBlocker { product: string, label: string, reason: string }

/**
 * D121: a theme may be published as bookable only when every item in its
 * default bundle is a published product. `published` holds the product slugs
 * that have a published product in any host; `known` every product slug.
 */
export function bookableBlockers(r: Pick<ThemeRecord, 'status' | 'defaultBundle'>, published: Set<string>, known: Set<string>): BundleBlocker[] {
  if (r.status !== 'bookable') return []
  return r.defaultBundle
    .filter(b => !published.has(b.product))
    .map(b => ({ product: b.product, label: b.label, reason: known.has(b.product) ? 'not published in Catalogue yet' : 'no such product in any catalogue' }))
}

/** The fields that differ between two records, as short lines for the review and the audit log */
export function themeChanges(before: ThemeRecord, after: ThemeRecord): string[] {
  const label: Record<string, string> = {
    name: 'Name', status: 'Status', order: 'Order on the home page', booking: 'Booking mode', policyPreset: 'Policy', splitPays: 'How a split is paid', startDay: 'First day', groupSize: 'Group size',
    defaultBundle: 'Default bundle', addOns: 'Add-ons', upsell: 'Upsell', tokens: 'Look', photoSet: 'Photo set'
  }
  const contentLabel: Record<string, string> = {
    tagline: 'Tagline', summary: 'Summary', intro: 'Intro', faqs: 'Questions', seo: 'Search title and description', interest: 'Interest sign-up', needs: 'Needs before opening', media: 'Hero photo and clip'
  }
  const same = (a: unknown, b: unknown) => canonical(a) === canonical(b)
  const out: string[] = []
  for (const k of Object.keys(label) as Array<keyof ThemeRecord>) {
    if (same(before[k], after[k])) continue
    if (k === 'status') out.push(`Status: ${before.status} → ${after.status}`)
    else if (k === 'startDay') out.push(`First day: ${WEEKDAYS[startDayOf(before.startDay)]} → ${WEEKDAYS[startDayOf(after.startDay)]}`)
    else if (k === 'tokens') {
      const t0 = before.tokens as Record<string, unknown>
      const t1 = after.tokens as Record<string, unknown>
      const keys = Object.keys(t1).filter(t => !same(t0[t], t1[t]))
      out.push(`Look: ${keys.map(t => `${t} ${String(t0[t] ?? '–')} → ${String(t1[t])}`).join(', ')}`)
    }
    else out.push(label[k]!)
  }
  const keys = new Set([...Object.keys(before.content), ...Object.keys(after.content)])
  for (const k of keys) {
    if (!same((before.content as Record<string, unknown>)[k], (after.content as Record<string, unknown>)[k])) out.push(contentLabel[k] ?? `Content: ${k}`)
  }
  return out
}
