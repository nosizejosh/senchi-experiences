import { desc, eq, inArray } from 'drizzle-orm'
import { product, theme, themeDraft, themeVersion } from '~~/server/database/schema'
import type { H3Event } from 'h3'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireAuth } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { bookableBlockers, statusOrBundleChanged, themeRecordSchema, type BundleBlocker, type ThemeRecord } from '../../shared/utils/themeRules'

/**
 * System → Themes editing (#124, D120–D122). The live theme is the `theme`
 * row guests read; edits wait in `theme_draft`; publishing copies the draft
 * onto the row and keeps the version in `theme_version`. Sys-admins only:
 * every route calls requireSysAdmin() first.
 */
type ThemeRow = typeof theme.$inferSelect

/** Signed-in sys-admin, first thing in every route (D24, D27): 401 signed out, 403 otherwise */
export async function requireThemeAdmin(event: H3Event) {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  return user
}

export const THEME_SLUG = /^[a-z0-9-]{2,60}$/

/** The editable record of a live theme row */
export function rowToRecord(row: ThemeRow): ThemeRecord {
  return {
    name: row.name,
    status: row.status as ThemeRecord['status'],
    order: row.sortOrder,
    booking: (row.bookingMode ?? null) as ThemeRecord['booking'],
    policyPreset: row.policyPresetSlug ?? null,
    groupSize: (row.groupSize ?? null) as ThemeRecord['groupSize'],
    defaultBundle: (row.defaultBundle ?? []) as unknown as ThemeRecord['defaultBundle'],
    addOns: row.addOns ?? [],
    upsell: (row.upsell ?? null) as ThemeRecord['upsell'],
    tokens: row.tokens as unknown as ThemeRecord['tokens'],
    photoSet: row.photoSet ?? null,
    content: (row.content ?? {}) as ThemeRecord['content']
  }
}

/** The columns a published record writes onto the theme row */
export function recordToRow(r: ThemeRecord) {
  return {
    name: r.name,
    status: r.status,
    sortOrder: r.order,
    bookingMode: r.booking,
    policyPresetSlug: r.policyPreset,
    groupSize: r.groupSize,
    defaultBundle: r.defaultBundle as unknown as Array<Record<string, string>>,
    addOns: r.addOns,
    upsell: r.upsell,
    tokens: r.tokens as unknown as Record<string, string>,
    photoSet: r.photoSet,
    content: r.content as Record<string, unknown>
  }
}

export async function loadTheme(slug: string) {
  if (!THEME_SLUG.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Theme not found' })
  const db = getAdminDB()
  const [row] = await db.select().from(theme).where(eq(theme.slug, slug)).limit(1)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Theme not found' })
  const [draft] = await db.select().from(themeDraft).where(eq(themeDraft.themeId, row.id)).limit(1)
  const [latest] = await db.select({ version: themeVersion.version, publishedAt: themeVersion.publishedAt })
    .from(themeVersion).where(eq(themeVersion.themeId, row.id)).orderBy(desc(themeVersion.version)).limit(1)
  return { row, draft: draft ?? null, latest: latest ?? null }
}

/** Every bundle product's state across all hosts, for the editor and the bookable check */
export async function bundleStates(slugs: string[]) {
  const unique = [...new Set(slugs)]
  const rows = unique.length
    ? await getAdminDB().select({ slug: product.slug, status: product.status }).from(product).where(inArray(product.slug, unique))
    : []
  const known = new Set(rows.map(r => r.slug))
  const published = new Set(rows.filter(r => r.status === 'published').map(r => r.slug))
  const states: Record<string, 'published' | 'draft' | 'missing'> = {}
  for (const s of unique) states[s] = published.has(s) ? 'published' : known.has(s) ? 'draft' : 'missing'
  return { known, published, states }
}

/**
 * Whether publishing `next` over `live` must pass the bookable check (D121):
 * only when the result is bookable and the status or the bundle changes, so
 * wording can still be fixed on a theme the seed made bookable earlier.
 */
export async function blockersFor(next: ThemeRecord, live: ThemeRecord): Promise<BundleBlocker[]> {
  if (next.status !== 'bookable') return []
  if (!statusOrBundleChanged(live, next)) return []
  const { known, published } = await bundleStates(next.defaultBundle.map(b => b.product))
  return bookableBlockers(next, published, known)
}

/** Parse a record from a request body, or 400 with the first problem */
export function parseRecord(body: unknown): ThemeRecord {
  const parsed = themeRecordSchema.safeParse((body as { record?: unknown } | null)?.record)
  if (!parsed.success) {
    const i = parsed.error.issues[0]
    throw createError({ statusCode: 400, statusMessage: i ? `${i.path.join(' › ')}: ${i.message}` : 'Check the theme' })
  }
  return parsed.data
}

/**
 * Drop the cached public theme page and lists so guests see a publish at once
 * (they cache for 5 minutes). Nitro keeps a cached handler's answer at
 * `nitro:handlers:<name>:<key>.json` in the cache storage, with the key's
 * non-word characters removed.
 */
export async function clearThemeCaches(slug: string) {
  const storage = useStorage('cache')
  const page = `nitro:handlers:theme-by-slug:${slug.replace(/\W/g, '')}`
  const keys = await storage.getKeys('nitro:handlers').catch(() => [] as string[])
  await Promise.all(keys
    .filter(k => k.startsWith(page) || k.startsWith('nitro:handlers:themes-list:'))
    .map(k => storage.removeItem(k)))
}
