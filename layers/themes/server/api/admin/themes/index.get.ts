import { asc, sql } from 'drizzle-orm'
import { theme, themeDraft, themeVersion } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { bookableThemesMissingProducts, requireThemeAdmin } from '../../../utils/themeAdmin'

/**
 * GET /api/admin/themes — sys-admins only (#124). Every theme, hidden ones
 * too, with whether it has unpublished edits and its last back-office
 * version (none means the seed file still keeps it, D120), and for a
 * bookable theme the bundle products no longer published (#428, D135).
 */
export default defineEventHandler(async (event) => {
  await requireThemeAdmin(event)
  const [rows, missing] = await Promise.all([getAdminDB()
    .select({
      slug: theme.slug,
      name: theme.name,
      status: theme.status,
      order: theme.sortOrder,
      tokens: theme.tokens,
      tagline: sql<string | null>`${theme.content}->>'tagline'`,
      hasDraft: sql<boolean>`exists (select 1 from ${themeDraft} where ${themeDraft.themeId} = ${theme.id})`,
      version: sql<number | null>`(select max(${themeVersion.version}) from ${themeVersion} where ${themeVersion.themeId} = ${theme.id})`
    })
    .from(theme)
    .orderBy(asc(theme.sortOrder), asc(theme.slug)), bookableThemesMissingProducts()])
  return rows.map(t => ({ ...t, unpublishedBundle: missing[t.slug] ?? [] }))
})
