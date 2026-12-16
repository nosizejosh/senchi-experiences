import { and, desc, eq, inArray, ne } from 'drizzle-orm'
import { policyPreset, product, theme, themeDraft, themeVersion } from '~~/server/database/schema'
import type { H3Event } from 'h3'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireAuth } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { bookableBlockers, rowToRecord, statusOrBundleChanged, themeRecordSchema, type BundleBlocker, type ThemeRecord } from '../../shared/utils/themeRules'

/**
 * System → Themes editing (#124, D120–D122). The live theme is the `theme`
 * row guests read; edits wait in `theme_draft`; publishing copies the draft
 * onto the row and keeps the version in `theme_version`. Sys-admins only:
 * every route calls requireSysAdmin() first.
 */
/** Signed-in sys-admin, first thing in every route (D24, D27): 401 signed out, 403 otherwise */
export async function requireThemeAdmin(event: H3Event) {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  return user
}

export const THEME_SLUG = /^[a-z0-9-]{2,60}$/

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
  // A bookable theme sells under a policy that exists: without one a quote has no deposit rule or refund tiers
  if (next.policyPreset) {
    const [preset] = await getAdminDB().select({ slug: policyPreset.slug }).from(policyPreset).where(eq(policyPreset.slug, next.policyPreset)).limit(1)
    if (!preset) return [{ product: '', label: `Policy ${next.policyPreset}`, reason: 'no such policy preset' }]
  }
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
 * Drop the cached public theme page, the themes list and the agent-facing
 * records (sitemap, llms.txt) so a publish shows at once (they cache for 5 to
 * 10 minutes). Nitro keeps a cached handler's answer at
 * `nitro:handlers:<name>:<key>.json` in the cache storage, with the key's
 * non-word characters removed.
 */
export async function clearThemeCaches(slug: string) {
  const storage = useStorage('cache')
  const page = `nitro:handlers:theme-by-slug:${slug.replace(/\W/g, '')}`
  // The occasion's page is a cached function since #493 (its consent signature is made per request).
  // A function's key is stored as given (`lake-day-out.json`); a handler's has its \W stripped
  const pageFn = `nitro:functions:theme-by-slug:${slug}.`
  const keys = [
    ...await storage.getKeys('nitro:handlers').catch(() => [] as string[]),
    ...await storage.getKeys('nitro:functions:theme-by-slug').catch(() => [] as string[]),
    // The sitemap, llms.txt and other agent-facing lists read loadGeoRecords() (10 minutes)
    ...await storage.getKeys('nitro:functions:geo-records').catch(() => [] as string[])
  ]
  await Promise.all(keys
    .filter(k => k.startsWith(page) || k.startsWith(pageFn) || k.startsWith('nitro:handlers:themes-list:') || k.startsWith('nitro:functions:geo-records'))
    .map(k => storage.removeItem(k)))
}

/**
 * Bookable themes that lost a bundle product after they were published
 * (#428, D135): D121's check runs only when a theme is published, so a
 * product unpublished later in Catalogue leaves its theme bookable with
 * that stop unpriced. Flagged, never changed: System → Themes shows it, and
 * Catalogue warns before a product in a bookable bundle is unpublished.
 */
export async function bookableThemesMissingProducts() {
  const rows = await getAdminDB().select().from(theme).where(eq(theme.status, 'bookable'))
  // A record has no slug: keep the row's beside it
  const records = rows.map(row => ({ slug: row.slug, record: rowToRecord(row) }))
  const { known, published } = await bundleStates(records.flatMap(r => r.record.defaultBundle.map(b => b.product)))
  const out: Record<string, BundleBlocker[]> = {}
  for (const { slug, record } of records) {
    const missing = bookableBlockers(record, published, known)
    if (missing.length) out[slug] = missing
  }
  return out
}

/**
 * The bookable themes whose default bundle names this product and would lose
 * its price without it (#428, D135): none while another host's product with
 * the same address is on sale, since stops are matched by address (D121).
 */
export async function bookableThemesWith(productSlug: string, exceptId: string) {
  const db = getAdminDB()
  const [other] = await db.select({ id: product.id }).from(product)
    .where(and(eq(product.slug, productSlug), eq(product.status, 'published'), ne(product.id, exceptId))).limit(1)
  if (other) return []
  const rows = await db.select({ slug: theme.slug, name: theme.name, bundle: theme.defaultBundle }).from(theme).where(eq(theme.status, 'bookable'))
  return rows.filter(t => (t.bundle ?? []).some(b => b.product === productSlug)).map(({ slug, name }) => ({ slug, name }))
}
