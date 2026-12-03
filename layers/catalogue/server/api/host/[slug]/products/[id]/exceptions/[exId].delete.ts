import { and, eq } from 'drizzle-orm'
import { scheduleException } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'

/** DELETE /api/host/:slug/products/:id/exceptions/:exId (#28) */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const productId = routeId(event)
  const exId = routeId(event, 'exId')
  const deleted = await getAdminDB().delete(scheduleException)
    .where(and(eq(scheduleException.id, exId), eq(scheduleException.productId, productId), eq(scheduleException.organizationId, org.id)))
    .returning({ id: scheduleException.id })
  if (!deleted.length) throw createError({ statusCode: 404, statusMessage: 'Date not found' })
  await logAuditEvent({ userId: user.id, category: 'catalogue', action: 'schedule.exception.remove', targetType: 'product', targetId: productId, status: 'success' })
  // Guests see the change on their next page load (#177)
  await clearPublicCaches()
  // The product's slots follow its schedule within a minute (#34)
  await queueSlotSync(productId)
  return { ok: true }
})
