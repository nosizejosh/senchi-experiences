import type { H3Event } from 'h3'
import { and, eq } from 'drizzle-orm'
import { member, organization } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { memberRole } from '~~/server/utils/orgKinds'
import { isScoutRole, isTeamRole, roleMay } from '~~/server/utils/permissions'

/**
 * The scout behind a request to /api/scout/<organisation>/… (#1102, D441).
 * The one door the role opens: `requireOrgAccess()` refuses a scout, this
 * refuses everyone else, sys-admins too, who read prospects in System →
 * Scouts. Scouts work for the platform organisation; anywhere else the role
 * opens nothing. The role is read from the database each time, so taking it
 * away ends their access at once.
 */
export async function requireScout(event: H3Event, action: 'create' | 'read' | 'update' = 'read') {
  setHeader(event, 'cache-control', 'private, no-store')
  const user = await requireAuth(event)
  const slug = getRouterParam(event, 'slug') ?? ''
  const [org] = await getAdminDB().select({ id: organization.id, slug: organization.slug }).from(organization)
    .where(and(eq(organization.slug, slug), eq(organization.isPlatform, true))).limit(1)
  const role = org ? await memberRole(org.id, user.id) : null
  // The same answer for no such organisation, so an address says nothing
  if (!org || !isScoutRole(role) || !roleMay(role, 'prospect', action)) throw createError({ statusCode: 403, statusMessage: 'This is for scouts.' })
  // What waits on a phone says whose it is (#1103): someone else signed in there since, and it must not be sent as theirs
  const sentAs = getHeader(event, 'x-scout')
  if (sentAs && sentAs !== user.id) throw createError({ statusCode: 403, statusMessage: 'Someone else is signed in on this phone now.', data: { reason: 'person' } })
  return { user, org }
}

/** Where someone scouts and does nothing else, so signing in takes them there; someone on the team too keeps the back office */
export async function scoutsFor(userId: string): Promise<string | null> {
  const rows = await getAdminDB().select({ slug: organization.slug, role: member.role }).from(member).innerJoin(organization, eq(organization.id, member.organizationId))
    .where(and(eq(member.userId, userId), eq(organization.isPlatform, true)))
  return rows.find(r => isScoutRole(r.role) && !isTeamRole(r.role))?.slug ?? null
}

/** The platform organisation, which System's scouts belong to */
export async function platformOrg() {
  const [org] = await getAdminDB().select({ id: organization.id, slug: organization.slug, name: organization.name }).from(organization).where(eq(organization.isPlatform, true)).limit(1)
  if (!org) throw createError({ statusCode: 503, statusMessage: 'The platform organisation isn\'t set up yet' })
  return org
}
