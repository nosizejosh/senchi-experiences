import { count, desc, eq } from 'drizzle-orm'
import { member, organization, orgKindRequest } from '../../../database/schema'
import { getAdminDB } from '../../../utils/db-admin'
import { requireAuth } from '../../../utils/auth'
import { isSystemAdmin } from '../../../utils/isSystemAdmin'
import { orgProfile } from '../../../utils/orgKinds'

/** GET /api/admin/organizations — every organisation with kinds, join history, members and pending host requests (D25). */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  const db = getAdminDB()
  const orgs = await db.select().from(organization).orderBy(desc(organization.createdAt))
  const counts = await db.select({ orgId: member.organizationId, n: count() }).from(member).groupBy(member.organizationId)
  const pending = await db.select().from(orgKindRequest).where(eq(orgKindRequest.status, 'pending'))
  const n = new Map(counts.map(c => [c.orgId, Number(c.n)]))
  return orgs.map(o => ({
    ...orgProfile(o),
    members: n.get(o.id) ?? 0,
    pendingHostRequest: pending.find(r => r.organizationId === o.id)
      ? { id: pending.find(r => r.organizationId === o.id)!.id, createdAt: pending.find(r => r.organizationId === o.id)!.createdAt }
      : null
  }))
})
