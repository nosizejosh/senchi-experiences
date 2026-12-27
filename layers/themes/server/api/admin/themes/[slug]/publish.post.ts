import { eq, sql } from 'drizzle-orm'
import { theme, themeDraft, themeVersion } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { blockersFor, loadTheme, requireThemeAdmin } from '../../../../utils/themeAdmin'
import { clearPublicCaches } from '../../../../../../catalogue/server/utils/publicCache'
import { rowToRecord, themeChanges, themeProblems, themeRecordSchema, withStartDay } from '../../../../../shared/utils/themeRules'

/**
 * POST /api/admin/themes/:slug/publish — sys-admins only (#124). A one-way
 * door (D88): guests, search engines and AI assistants see the result. Needs
 * `{ confirm: true, version, draftUpdatedAt }`: the last published version
 * and the draft the reviewer saw (409 if someone published since, or the
 * draft changed after the review opened). Refuses (422) a draft
 * with problems, or a bookable theme whose status or bundle changes while a
 * bundle item isn't published (D121). In one transaction it keeps the
 * version, writes the theme row and clears the draft; from then on the seed
 * leaves this theme alone (D120). Audited with the list of changes.
 */
export default defineEventHandler(async (event) => {
  const user = await requireThemeAdmin(event)
  const slug = getRouterParam(event, 'slug') ?? ''
  const body = await readBody(event).catch(() => null) as { confirm?: unknown, version?: unknown, draftUpdatedAt?: unknown } | null
  if (body?.confirm !== true || typeof body.version !== 'number' || typeof body.draftUpdatedAt !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'Confirm publishing, with the version you reviewed' })
  }

  const { row, draft, latest } = await loadTheme(slug)
  if (!draft) throw createError({ statusCode: 409, statusMessage: 'Nothing to publish: there is no draft' })
  const stale = () => createError({ statusCode: 409, statusMessage: 'Someone published this theme since you opened it. Reload and review again.' })
  if ((latest?.version ?? 0) !== body.version) throw stale()
  // Only the draft that was reviewed goes live: another tab's later save means review again
  if (new Date(body.draftUpdatedAt).getTime() !== draft.updatedAt.getTime()) {
    throw createError({ statusCode: 409, statusMessage: 'The draft changed after you opened the review. Review it again.' })
  }

  const parsed = themeRecordSchema.safeParse(draft.data)
  const problems = themeProblems(draft.data)
  if (!parsed.success || problems.length) {
    throw createError({ statusCode: 422, statusMessage: 'Fix the problems before publishing', data: { problems } })
  }
  const next = withStartDay(parsed.data, row)
  const live = rowToRecord(row)
  const blockers = await blockersFor(next, live)
  if (blockers.length) {
    throw createError({ statusCode: 422, statusMessage: 'Every item in the bundle must be published before the theme is bookable', data: { blockers } })
  }
  const changes = themeChanges(live, next)
  if (!changes.length) throw createError({ statusCode: 409, statusMessage: 'Nothing to publish: the draft is the same as live' })
  const version = (latest?.version ?? 0) + 1

  try {
    await getAdminDB().transaction(async (tx) => {
      // Lock the theme row so two publishes queue; the second then sees the new version
      await tx.select({ id: theme.id }).from(theme).where(eq(theme.id, row.id)).for('update')
      const [now] = await tx.select({ v: sql<number>`coalesce(max(${themeVersion.version}), 0)` }).from(themeVersion).where(eq(themeVersion.themeId, row.id))
      if (Number(now?.v ?? 0) !== body.version) throw stale()
      const [still] = await tx.select({ at: themeDraft.updatedAt }).from(themeDraft).where(eq(themeDraft.themeId, row.id)).for('update')
      if (!still || still.at.getTime() !== draft.updatedAt.getTime()) throw createError({ statusCode: 409, statusMessage: 'The draft changed after you opened the review. Review it again.' })
      await tx.insert(themeVersion).values({ themeId: row.id, version, data: next, changes, publishedBy: user.id })
    await tx.update(theme).set({
      name: next.name, status: next.status, sortOrder: next.order, bookingMode: next.booking, policyPresetSlug: next.policyPreset, splitPays: next.splitPays ?? null, startDay: next.startDay,
      groupSize: next.groupSize, defaultBundle: next.defaultBundle as unknown as Array<Record<string, string>>, addOns: next.addOns,
      upsell: next.upsell, tokens: next.tokens as unknown as Record<string, string>, photoSet: next.photoSet,
      content: next.content as Record<string, unknown>, updatedAt: new Date()
    }).where(eq(theme.id, row.id))
      await tx.delete(themeDraft).where(eq(themeDraft.themeId, row.id))
    })
  }
  catch (e) {
    if ((e as { statusCode?: number }).statusCode === 409) throw e
    if ((e as { code?: string, cause?: { code?: string } }).code === '23505' || (e as { cause?: { code?: string } }).cause?.code === '23505') throw stale()
    throw e
  }
  await clearPublicCaches()
  await logAuditEvent({
    userId: user.id, category: 'catalogue', action: 'theme.publish', targetType: 'theme', targetId: row.id, status: 'success',
    details: JSON.stringify({ slug, version, changes })
  })
  return { ok: true, version, changes }
})
