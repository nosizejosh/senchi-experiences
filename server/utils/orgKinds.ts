/**
 * Organisation kinds and join history (D24, D25).
 *
 * Kinds: is_platform (82Brands), is_host (a full tenant), is_partner. How an
 * organisation joined (joined_as, joined_via, created_at) is history and is
 * never changed; becoming a host later sets host_since and is audited.
 */
import type { H3Event } from 'h3'
import { and, desc, eq } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { member, organization, orgKindRequest } from '../database/schema'
import { getAdminDB } from './db-admin'
import { requireAuth } from './auth'
import { isSystemAdmin } from './isSystemAdmin'
import { isTeamRole } from './permissions'
import { logAuditEvent } from './auditLogger'

export type OrgKindFlags = { isHost?: boolean, isPartner?: boolean }
export type JoinedAs = 'platform' | 'host' | 'partner' | 'organiser'
export type JoinedVia = 'bootstrap' | 'platform' | 'self_signup'

/** Set kind flags, stamping host_since / partner_since the first time, and audit it. `db`: a transaction it must stand or fall with */
export async function setOrgKinds(orgId: string, flags: OrgKindFlags, actorId: string | null, reason: string, db: Pick<ReturnType<typeof getAdminDB>, 'select' | 'update'> = getAdminDB()) {
  const [org] = await db.select().from(organization).where(eq(organization.id, orgId)).limit(1)
  if (!org) throw createError({ statusCode: 404, statusMessage: 'Organisation not found' })
  const now = new Date()
  const update: Record<string, unknown> = {}
  if (flags.isHost !== undefined) {
    update.isHost = flags.isHost
    if (flags.isHost && !org.hostSince) update.hostSince = now
  }
  if (flags.isPartner !== undefined) {
    update.isPartner = flags.isPartner
    if (flags.isPartner && !org.partnerSince) update.partnerSince = now
  }
  if (!Object.keys(update).length) return org
  await db.update(organization).set(update).where(eq(organization.id, orgId))
  await logAuditEvent({
    userId: actorId ?? undefined,
    category: 'organization',
    action: 'kind_changed',
    targetType: 'organization',
    targetId: orgId,
    status: 'success',
    details: JSON.stringify({ from: { isHost: org.isHost, isPartner: org.isPartner }, to: flags, reason })
  })
  return { ...org, ...update }
}

/** The caller's membership role in an organisation, or null. */
export async function memberRole(orgId: string, userId: string): Promise<string | null> {
  const db = getAdminDB()
  const [m] = await db.select({ role: member.role }).from(member)
    .where(and(eq(member.organizationId, orgId), eq(member.userId, userId))).limit(1)
  return m?.role ?? null
}

/**
 * Load an organisation by slug for one of its own people (or a sys-admin).
 * A scout isn't one (#1102, D441): refused here, for every host, partner and
 * organisation route at once; their own routes ask `requireScout()`.
 */
export async function requireOrgAccess(event: H3Event, slug: string) {
  const user = await requireAuth(event)
  const db = getAdminDB()
  const [org] = await db.select().from(organization).where(eq(organization.slug, slug)).limit(1)
  if (!org) throw createError({ statusCode: 404, statusMessage: 'Organisation not found' })
  const held = await memberRole(org.id, user.id)
  const role = isTeamRole(held) ? held : null
  if (!role && !isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  return { user, org, role }
}

export async function latestKindRequest(orgId: string) {
  const db = getAdminDB()
  const [r] = await db.select().from(orgKindRequest)
    .where(eq(orgKindRequest.organizationId, orgId))
    .orderBy(desc(orgKindRequest.createdAt)).limit(1)
  return r ?? null
}

export async function createKindRequest(orgId: string, userId: string, note?: string) {
  const db = getAdminDB()
  const id = uuidv7()
  await db.insert(orgKindRequest).values({ id, organizationId: orgId, requestedKind: 'host', requestedBy: userId, note: note || null })
  return id
}

export async function decideKindRequest(requestId: string, approve: boolean, actorId: string | null) {
  const db = getAdminDB()
  const [req] = await db.select().from(orgKindRequest).where(eq(orgKindRequest.id, requestId)).limit(1)
  if (!req) throw createError({ statusCode: 404, statusMessage: 'Request not found' })
  if (req.status !== 'pending') throw createError({ statusCode: 409, statusMessage: 'Already decided', message: `This request was already ${req.status}` })
  await db.update(orgKindRequest)
    .set({ status: approve ? 'approved' : 'declined', decidedBy: actorId, decidedAt: new Date() })
    .where(eq(orgKindRequest.id, requestId))
  if (approve) await setOrgKinds(req.organizationId, { isHost: true }, actorId, 'host request approved')
  return { ...req, status: approve ? 'approved' : 'declined' }
}

/** What the dashboard needs to know about an organisation. */
export function orgProfile(org: typeof organization.$inferSelect) {
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    isPlatform: org.isPlatform,
    isHost: org.isHost,
    isPartner: org.isPartner,
    joinedAs: org.joinedAs,
    joinedVia: org.joinedVia,
    joinedAt: org.createdAt,
    hostSince: org.hostSince,
    partnerSince: org.partnerSince
  }
}
