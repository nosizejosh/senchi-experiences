import { and, eq, sql } from 'drizzle-orm'
import { organization, partnerProfile, partnership, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'

/** GET /api/host/:slug/partners — the host's partners with their agreement status (#28) */
export default defineEventHandler(async (event) => {
  const { org, canEdit } = await requireHostAccess(event)
  const db = getAdminDB()
  const rows = await db
    .select({
      partnershipId: partnership.id,
      partnerId: organization.id,
      name: organization.name,
      slug: organization.slug,
      partnerType: partnerProfile.partnerType,
      profileStatus: partnerProfile.status,
      licenceExpiresOn: partnerProfile.licenceExpiresOn,
      insuranceExpiresOn: partnerProfile.insuranceExpiresOn,
      ratesAreEstimates: partnership.ratesAreEstimates,
      ratesFixedUntil: partnership.ratesFixedUntil,
      rateBasis: partnership.rateBasis,
      products: sql<number>`(select count(*)::int from ${product} p where p.partnership_id = ${partnership.id})`,
      published: sql<number>`(select count(*)::int from ${product} p where p.partnership_id = ${partnership.id} and p.status = 'published')`
    })
    .from(partnership)
    .innerJoin(organization, eq(organization.id, partnership.partnerOrganizationId))
    .leftJoin(partnerProfile, eq(partnerProfile.organizationId, organization.id))
    .where(and(eq(partnership.hostOrganizationId, org.id)))
    .orderBy(organization.name)
  return { canEdit, partners: rows }
})
