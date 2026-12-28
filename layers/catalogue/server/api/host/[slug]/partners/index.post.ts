import { z } from 'zod'
import { PARTNER_TYPES } from '../../../../../shared/utils/partnerTypes'
import { eq } from 'drizzle-orm'
import { organization, partnerProfile, partnership } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { PERCENT_RULES, startScale } from '../../../../../shared/utils/percentRules'
import { D9_SCALE } from '~~/server/database/schema/organization'

/**
 * POST /api/host/:slug/partners — add a partner and link it to this host
 * (#28). Creating an organisation is a platform act (D24), so sys-admins
 * only. The partner gets join history (joined_as partner, via platform),
 * a profile and a partnership with the launch agreement's defaults.
 */
const body = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,48}$/, 'Lowercase letters, numbers and dashes')
    .refine(s => !['admin', 'api', 'signin', 'signup', 'experiences', 'partners', 'plan', 'checkout', 'booking', 'privacy', 'help', 'near', 'in', 'host'].includes(s), 'That address is reserved'),
  partnerType: z.enum(PARTNER_TYPES)
})

export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Only 82Brands can add a new partner organisation' })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the form' })
  const input = parsed.data
  const db = getAdminDB()

  const [taken] = await db.select({ id: organization.id }).from(organization).where(eq(organization.slug, input.slug)).limit(1)
  if (taken) throw createError({ statusCode: 409, statusMessage: `The address ${input.slug} is already used` })

  const percents = await rulesNow(PERCENT_RULES)
  const result = await db.transaction(async (tx) => {
    const id = crypto.randomUUID()
    await tx.insert(organization).values({
      id, name: input.name, slug: input.slug, createdAt: new Date(),
      isPartner: true, joinedAs: 'partner', joinedVia: 'platform', partnerSince: new Date()
    } as typeof organization.$inferInsert)
    await tx.insert(partnerProfile).values({ organizationId: id, partnerType: input.partnerType })
    const [deal] = await tx.insert(partnership).values({
      id: crypto.randomUUID(),
      hostOrganizationId: org.id,
      partnerOrganizationId: id,
      cancellationScale: startScale(D9_SCALE, percents),
      ratesAreEstimates: true
    } as typeof partnership.$inferInsert).returning({ id: partnership.id })
    return { partnerId: id, partnershipId: deal!.id }
  })

  await logAuditEvent({ userId: user.id, category: 'catalogue', action: 'partner.create', targetType: 'organization', targetId: result.partnerId, status: 'success', details: JSON.stringify({ host: org.slug, slug: input.slug }) })
  // Guests see the change on their next page load (#177)
  await clearPublicCaches()
  return result
})
