import { eq } from 'drizzle-orm'
import { file } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '~~/layers/activity/server/utils/trace'
import { isApplying } from '~~/server/utils/orgApplications'

/**
 * DELETE /api/org/files/:id?slug= — take a file off the organisation's list
 * (#267, D164). It is archived, not destroyed: the row is marked inactive
 * and the stored copy is kept, so nothing that pointed at it loses its
 * evidence. Destroying one for good is a sys-admin action (#494, D190).
 */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireOrgFiles(event)
  const row = await orgFileById(org.id, getRouterParam(event, 'id') ?? '')
  await getAdminDB().update(file).set({ isActive: false, updatedAt: new Date() }).where(eq(file.id, row.id))
  await trace({
    action: 'org_archive',
    userId: user.id,
    subject: { type: 'file', id: row.id },
    facts: { org: await isApplying(org.id) ? org.id : org.slug }
  })
  return { ok: true }
})
