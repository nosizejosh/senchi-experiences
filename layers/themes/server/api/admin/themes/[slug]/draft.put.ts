import { and, eq } from 'drizzle-orm'
import { themeDraft, themeVersion } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { loadTheme, parseRecord, requireThemeAdmin } from '../../../../utils/themeAdmin'
import { themeRecordSchema, withStartDay } from '../../../../../shared/utils/themeRules'

/**
 * PUT /api/admin/themes/:slug/draft — sys-admins only (#124). Saves the
 * editor's record as the theme's draft (one per theme; guests never see it).
 * `{ record }` saves what was typed; `{ fromVersion }` copies an earlier
 * published version into the draft, to publish it again. The record must have
 * the right shape (400); rule problems such as contrast are allowed in a
 * draft and stop only publishing.
 */
export default defineEventHandler(async (event) => {
  const user = await requireThemeAdmin(event)
  const { row } = await loadTheme(getRouterParam(event, 'slug') ?? '')
  const body = await readBody(event).catch(() => null) as { record?: unknown, fromVersion?: unknown } | null

  let record
  if (typeof body?.fromVersion === 'number' && Number.isInteger(body.fromVersion)) {
    const [v] = await getAdminDB().select({ data: themeVersion.data }).from(themeVersion)
      .where(and(eq(themeVersion.themeId, row.id), eq(themeVersion.version, body.fromVersion))).limit(1)
    const parsed = themeRecordSchema.safeParse(v?.data)
    if (!parsed.success) throw createError({ statusCode: 404, statusMessage: 'No such version' })
    record = withStartDay(parsed.data, row)
  }
  else {
    record = withStartDay(parseRecord(body), row)
  }

  const [saved] = await getAdminDB().insert(themeDraft)
    .values({ themeId: row.id, data: record, updatedBy: user.id })
    .onConflictDoUpdate({ target: themeDraft.themeId, set: { data: record, updatedBy: user.id, updatedAt: new Date() } })
    .returning({ updatedAt: themeDraft.updatedAt })
  return { draft: record, draftUpdatedAt: saved?.updatedAt ?? null }
})
