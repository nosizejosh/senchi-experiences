import { asc, desc, eq } from 'drizzle-orm'
import { policyPreset, themeVersion, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { bundleStates, loadTheme, requireThemeAdmin } from '../../../utils/themeAdmin'
import { rowToRecord, THEME_FONTS, withStartDay } from '../../../../shared/utils/themeRules'

/**
 * GET /api/admin/themes/:slug — sys-admins only (#124). The live record, the
 * draft if there is one, each bundle and add-on product's state in the
 * catalogue, the policy presets to choose from, the fonts, and the versions
 * published from here. The editor runs themeProblems() itself.
 */
export default defineEventHandler(async (event) => {
  await requireThemeAdmin(event)
  const { row, draft } = await loadTheme(getRouterParam(event, 'slug') ?? '')
  const live = rowToRecord(row)
  const saved = (draft?.data ?? null) as typeof live | null
  // A draft from before occasions had their own first day keeps the live one (#679)
  const record = saved && withStartDay(saved, row)
  const slugs = [...live.defaultBundle.map(b => b.product), ...live.addOns, ...(record?.defaultBundle.map(b => b.product) ?? []), ...(record?.addOns ?? [])]
  const { states } = await bundleStates(slugs)
  const db = getAdminDB()
  const presets = await db.select({ slug: policyPreset.slug, name: policyPreset.name }).from(policyPreset).orderBy(asc(policyPreset.slug))
  const versions = await db
    .select({ version: themeVersion.version, publishedAt: themeVersion.publishedAt, changes: themeVersion.changes, by: user.name })
    .from(themeVersion).leftJoin(user, eq(user.id, themeVersion.publishedBy))
    .where(eq(themeVersion.themeId, row.id)).orderBy(desc(themeVersion.version)).limit(20)
  return {
    slug: row.slug,
    live,
    draft: record,
    draftUpdatedAt: draft?.updatedAt ?? null,
    liveUpdatedAt: row.updatedAt,
    version: versions[0]?.version ?? 0,
    versions,
    products: states,
    presets,
    fonts: THEME_FONTS
  }
})
