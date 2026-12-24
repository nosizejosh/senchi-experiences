import { loadTheme, requireThemeAdmin } from '../../../../utils/themeAdmin'
import { buildThemePage } from '../../../../utils/themePage'
import { recordToRow, themeRecordSchema, withStartDay } from '../../../../../shared/utils/themeRules'

/**
 * GET /api/admin/themes/:slug/page — sys-admins only (#124). The theme page's
 * data as guests would get it if the draft were published: the draft laid
 * onto the live row, through the same builder as GET /api/themes/:slug. The
 * guest page reads it at /<slug>?preview=draft. Never cached; hidden themes
 * included. No draft: the live theme.
 */
export default defineEventHandler(async (event) => {
  await requireThemeAdmin(event)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  const { row, draft } = await loadTheme(getRouterParam(event, 'slug') ?? '')
  const parsed = themeRecordSchema.safeParse(draft?.data)
  const source = parsed.success ? { ...row, ...recordToRow(withStartDay(parsed.data, row)) } : row
  return buildThemePage(source)
})
