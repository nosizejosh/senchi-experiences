import { and, eq, isNull } from 'drizzle-orm'
import { stayClash } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireHostAccess, routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'

/** PATCH /api/host/:slug/clashes/:id — someone has seen to a night sold twice (#65, D323): it leaves the list, and comes back only if who is booked changes. Owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const [row] = await getAdminDB().update(stayClash).set({ handled: true, handledBy: user.id })
    .where(and(eq(stayClash.id, routeId(event)), eq(stayClash.organizationId, org.id), isNull(stayClash.resolvedAt))).returning({ productId: stayClash.productId, onDate: stayClash.onDate })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await logAuditEvent({ userId: user.id, category: 'catalogue', action: 'clash.handled', targetType: 'product', targetId: row.productId, status: 'success', details: JSON.stringify({ host: org.slug, onDate: row.onDate }) })
  return { ok: true }
})
