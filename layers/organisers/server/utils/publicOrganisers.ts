import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm'
import { organiserProfile, organization, orgApplication } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import type { GeoOrganiser } from '../../../catalogue/shared/utils/geo'
import { organisersOn } from './organiserData'

/**
 * The tour organisers search engines and assistants may know of (#1066), for
 * the sitemap and `llms.txt`: approved, not paused, while organisers are on,
 * the ones whose page anyone can open (`isLive()`). Their name, address and
 * line, as the page shows them, and nothing more. Read at each request, so a
 * pause takes them off at once.
 */
export async function publicOrganisers(): Promise<Array<GeoOrganiser & { id: string }>> {
  if (!(await organisersOn())) return []
  const rows = await getAdminDB().select({ id: organization.id, slug: organization.slug, name: organization.name, line: organiserProfile.line, updatedAt: organiserProfile.updatedAt }).from(organization)
    .innerJoin(orgApplication, eq(orgApplication.organizationId, organization.id))
    .innerJoin(organiserProfile, eq(organiserProfile.organizationId, organization.id))
    .where(and(eq(orgApplication.kind, 'organiser'), eq(orgApplication.status, 'approved'), isNull(organiserProfile.pausedAt), isNotNull(organization.slug)))
    .orderBy(asc(organization.name))
  return rows.map(o => ({ id: o.id, slug: o.slug!, name: o.name, line: o.line ?? '', updatedAt: o.updatedAt.toISOString() }))
}
