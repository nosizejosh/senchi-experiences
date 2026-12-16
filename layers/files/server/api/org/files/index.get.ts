import { and, desc, eq } from 'drizzle-orm'
import { file, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'

/**
 * GET /api/org/files?slug= — the organisation's files (#267, D164), newest
 * first. Owners, admins and sys-admins. No storage paths or links: a file
 * opens only through GET /api/org/files/:id?slug=.
 */
export default defineEventHandler(async (event) => {
  const { org } = await requireOrgFiles(event)
  const rows = await getAdminDB()
    .select({ id: file.id, name: file.originalName, type: file.mimeType, size: file.size, createdAt: file.createdAt, uploadedBy: user.name })
    .from(file).leftJoin(user, eq(user.id, file.uploadedBy))
    .where(and(eq(file.organizationId, org.id), eq(file.isActive, true)))
    .orderBy(desc(file.createdAt)).limit(500)
  return { files: rows }
})
