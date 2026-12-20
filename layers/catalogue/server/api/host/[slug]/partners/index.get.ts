import { and, eq, sql } from 'drizzle-orm'
import { organization, partnerProfile, partnership, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { REMINDER_RULES } from '~~/layers/booking/shared/utils/reminderRules'

/** GET /api/host/:slug/partners — the host's partners with their agreement status (#28) and checks running out (#136) */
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
  // Licences and checks that ran out or run out within 30 days (#136, D167)
  const kept = await keptChecks(org.id, rows.map(r => r.partnerId))
  const today = ghanaToday()
  const { checkWarnDays } = await rulesNow(REMINDER_RULES)
  return {
    canEdit,
    partners: rows.map((r) => {
      const statuses = [...latestByKind(kept.get(r.partnerId) ?? []).values()].map(d => checkStatus(d, today, checkWarnDays))
      return { ...r, checksExpired: statuses.filter(s => s === 'expired').length, checksExpiring: statuses.filter(s => s === 'expiring').length }
    })
  }
})
