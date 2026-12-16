import { and, eq, isNull } from 'drizzle-orm'
import { partnerCheck, partnership } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'

/**
 * DELETE /api/host/:slug/partners/:id/checks/:checkId — archive a check
 * recorded by mistake (#136, D166). Owners and admins. The record stays in
 * the history; it no longer counts. Any of this host's products that now
 * miss a required check come off sale at once (D167), and the answer names them.
 */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const checkId = routeId(event, 'checkId')
  const db = getAdminDB()
  const [deal] = await db.select({ id: partnership.id }).from(partnership)
    .where(and(eq(partnership.id, id), eq(partnership.hostOrganizationId, org.id))).limit(1)
  if (!deal) throw createError({ statusCode: 404, statusMessage: 'Partner not found' })
  const [row] = await db.update(partnerCheck).set({ archivedAt: new Date(), archivedBy: user.id })
    .where(and(eq(partnerCheck.id, checkId), eq(partnerCheck.partnershipId, deal.id), eq(partnerCheck.organizationId, org.id), isNull(partnerCheck.archivedAt)))
    .returning({ id: partnerCheck.id, kind: partnerCheck.kind })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Check not found' })
  await logAuditEvent({
    userId: user.id, category: 'catalogue', action: 'partner_check.archive', targetType: 'partnership', targetId: deal.id, status: 'success',
    details: JSON.stringify({ host: org.slug, check: row.id, kind: row.kind })
  })
  const unpublished = await unpublishOutOfDate({ hostId: org.id, actorId: user.id, reason: 'check archived' })
  await clearPublicCaches()
  return { ok: true, unpublished: unpublished.map(p => p.name) }
})
