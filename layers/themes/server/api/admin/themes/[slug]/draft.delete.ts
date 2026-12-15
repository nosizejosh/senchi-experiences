import { eq } from 'drizzle-orm'
import { themeDraft } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { loadTheme, requireThemeAdmin } from '../../../../utils/themeAdmin'

/**
 * DELETE /api/admin/themes/:slug/draft — sys-admins only (#124). Throws away
 * the unpublished edits. The live theme and its versions are untouched;
 * themes themselves are never deleted (D88).
 */
export default defineEventHandler(async (event) => {
  await requireThemeAdmin(event)
  const { row } = await loadTheme(getRouterParam(event, 'slug') ?? '')
  await getAdminDB().delete(themeDraft).where(eq(themeDraft.themeId, row.id))
  return { ok: true }
})
