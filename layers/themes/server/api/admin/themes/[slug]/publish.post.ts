import { eq } from 'drizzle-orm'
import { theme, themeDraft, themeVersion } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { blockersFor, clearThemeCaches, loadTheme, requireThemeAdmin, rowToRecord } from '../../../../utils/themeAdmin'
import { themeChanges, themeProblems, themeRecordSchema } from '../../../../../shared/utils/themeRules'

/**
 * POST /api/admin/themes/:slug/publish — sys-admins only (#124). A one-way
 * door (D88): guests, search engines and AI assistants see the result. Needs
 * `{ confirm: true, version }`, where `version` is the last published version
 * the reviewer saw (409 if someone published since). Refuses (422) a draft
 * with problems, or a bookable theme whose status or bundle changes while a
 * bundle item isn't published (D121). In one transaction it keeps the
 * version, writes the theme row and clears the draft; from then on the seed
 * leaves this theme alone (D120). Audited with the list of changes.
 */
export default defineEventHandler(async (event) => {
  const user = await requireThemeAdmin(event)
  const slug = getRouterParam(event, 'slug') ?? ''
  const body = await readBody(event).catch(() => null) as { confirm?: unknown, version?: unknown } | null
  if (body?.confirm !== true || typeof body.version !== 'number') {
    throw createError({ statusCode: 400, statusMessage: 'Confirm publishing, with the version you reviewed' })
  }

  const { row, draft, latest } = await loadTheme(slug)
  if (!draft) throw createError({ statusCode: 409, statusMessage: 'Nothing to publish: there is no draft' })
  if ((latest?.version ?? 0) !== body.version) throw createError({ statusCode: 409, statusMessage: 'Someone published this theme since you opened it. Reload and review again.' })

  const parsed = themeRecordSchema.safeParse(draft.data)
  const problems = themeProblems(draft.data)
  if (!parsed.success || problems.length) {
    throw createError({ statusCode: 422, statusMessage: 'Fix the problems before publishing', data: { problems } })
  }
  const next = parsed.data
  const live = rowToRecord(row)
  const blockers = await blockersFor(next, live)
  if (blockers.length) {
    throw createError({ statusCode: 422, statusMessage: 'Every item in the bundle must be published before the theme is bookable', data: { blockers } })
  }
  const changes = themeChanges(live, next)
  if (!changes.length) throw createError({ statusCode: 409, statusMessage: 'Nothing to publish: the draft is the same as live' })
  const version = (latest?.version ?? 0) + 1

  await getAdminDB().transaction(async (tx) => {
    await tx.insert(themeVersion).values({ themeId: row.id, version, data: next, changes, publishedBy: user.id })
    await tx.update(theme).set({
      name: next.name, status: next.status, sortOrder: next.order, bookingMode: next.booking, policyPresetSlug: next.policyPreset,
      groupSize: next.groupSize, defaultBundle: next.defaultBundle as unknown as Array<Record<string, string>>, addOns: next.addOns,
      upsell: next.upsell, tokens: next.tokens as unknown as Record<string, string>, photoSet: next.photoSet,
      content: next.content as Record<string, unknown>, updatedAt: new Date()
    }).where(eq(theme.id, row.id))
    await tx.delete(themeDraft).where(eq(themeDraft.themeId, row.id))
  })
  await clearThemeCaches(slug)
  await logAuditEvent({
    userId: user.id, category: 'catalogue', action: 'theme.publish', targetType: 'theme', targetId: row.id, status: 'success',
    details: JSON.stringify({ slug, version, changes })
  })
  return { ok: true, version, changes }
})
