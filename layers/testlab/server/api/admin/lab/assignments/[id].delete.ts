import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { testAssignment, testReport } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'

/** DELETE /api/admin/lab/assignments/:id — sys-admins only (#282): take back an assignment nobody has reported on yet (409 otherwise) */
export default defineEventHandler(async (event) => {
  const admin = await requireLabAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const db = getAdminDB()
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(testReport).where(eq(testReport.assignmentId, id))
  if (n > 0) throw createError({ statusCode: 409, statusMessage: 'Reports have been sent for it, so it stays' })
  const [row] = await db.delete(testAssignment).where(eq(testAssignment.id, id)).returning({ id: testAssignment.id })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await logAuditEvent({ userId: admin.id, category: 'platform', action: 'testlab.round.unassign', targetType: 'test_assignment', targetId: id, status: 'success' })
  return { ok: true }
})
