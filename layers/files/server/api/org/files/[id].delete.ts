import { eq } from 'drizzle-orm'
import { file } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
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
  await logAuditEvent({
    userId: user.id, category: 'file', action: 'org_archive', targetType: 'file', targetId: row.id, status: 'success',
    // An applicant by its id, never its address (#729)
    details: JSON.stringify({ org: await isApplying(org.id) ? org.id : org.slug })
  })
  return { ok: true }
})
