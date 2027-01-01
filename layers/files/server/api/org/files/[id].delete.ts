import { eq } from 'drizzle-orm'
import { file, partnership } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '~~/layers/activity/server/utils/trace'
import { isApplying } from '~~/server/utils/orgApplications'

/**
 * DELETE /api/org/files/:id?slug= — take a file off the organisation's list
 * (#267, D164). It is archived, not destroyed: the row is marked inactive
 * and the stored copy is kept, so nothing that pointed at it loses its
 * evidence. But a partner's paper agreement comes off their page first (#1436).
 * Destroying one for good is a sys-admin action (#494, D190).
 */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireOrgFiles(event)
  const row = await orgFileById(org.id, getRouterParam(event, 'id') ?? '')
  await getAdminDB().transaction(async (tx) => {
    // The same lock a partner's save takes as it puts a copy on an agreement
    await tx.select({ id: file.id }).from(file).where(eq(file.id, row.id)).for('update')
    if (await tx.$count(partnership, eq(partnership.agreementFileId, row.id))) throw createError({ statusCode: 409, statusMessage: 'It is the copy of a partner\'s paper agreement. Take it off the partner\'s page first' })
    await tx.update(file).set({ isActive: false, updatedAt: new Date() }).where(eq(file.id, row.id))
  })
  await trace({
    action: 'org_archive',
    userId: user.id,
    subject: { type: 'file', id: row.id },
    facts: { org: await isApplying(org.id) ? org.id : org.slug }
  })
  return { ok: true }
})
