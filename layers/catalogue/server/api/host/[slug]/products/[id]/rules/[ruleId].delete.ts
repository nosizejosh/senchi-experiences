import { and, eq } from 'drizzle-orm'
import { scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'

/** DELETE /api/host/:slug/products/:id/rules/:ruleId (#28) */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const productId = routeId(event)
  const ruleId = routeId(event, 'ruleId')
  const deleted = await getAdminDB().delete(scheduleRule)
    .where(and(eq(scheduleRule.id, ruleId), eq(scheduleRule.productId, productId), eq(scheduleRule.organizationId, org.id)))
    .returning({ id: scheduleRule.id })
  if (!deleted.length) throw createError({ statusCode: 404, statusMessage: 'Rule not found' })
  await logAuditEvent({ userId: user.id, category: 'catalogue', action: 'schedule.rule.remove', targetType: 'product', targetId: productId, status: 'success' })
  return { ok: true }
})
