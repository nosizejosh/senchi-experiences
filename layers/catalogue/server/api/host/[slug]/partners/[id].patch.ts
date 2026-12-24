import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { organization, partnerProfile, partnership, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { whatsappOn } from '~~/server/utils/whatsapp'

/**
 * PATCH /api/host/:slug/partners/:id — the agreement terms and the
 * partner's operating details (#28). In Phase 0 partners don't sign in, so
 * the host keeps their profile. Payout details are a gateway recipient code
 * only, never an account or phone number (CLAUDE.md).
 */
const tier = z.object({ minDaysBefore: z.number().int().min(0).max(365), partnerKeepsPercent: z.number().int().min(0).max(100) })
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable()
const body = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  agreement: z.object({
    rateBasis: z.enum(['net_rate', 'commission']).optional(),
    commissionPercent: z.number().int().min(0).max(100).nullable().optional(),
    ratesFixedUntil: date.optional(),
    confirmationWindowHours: z.number().int().min(1).max(72).optional(),
    cancellationScale: z.array(tier).min(1).max(6).optional(),
    guestDataDays: z.number().int().min(1).max(365).optional(),
    ratesAreEstimates: z.boolean().optional(),
    status: z.enum(['active', 'paused', 'ended']).optional(),
    signedOn: date.optional()
  }).optional(),
  profile: z.object({
    partnerType: z.enum(['cruise', 'restaurant', 'resort', 'lodge', 'driver', 'cook', 'other']).optional(),
    whatsappContact: z.string().trim().max(30).nullable().optional(),
    licenceExpiresOn: date.optional(),
    insuranceExpiresOn: date.optional(),
    payoutMethod: z.enum(['mobile_money', 'bank']).nullable().optional(),
    payoutRecipientRef: z.string().trim().regex(/^RCP_[A-Za-z0-9]+$/, 'A Paystack recipient code starts with RCP_').nullable().optional(),
    status: z.enum(['onboarding', 'active', 'paused', 'ended']).optional()
  }).optional()
})

export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the form' })
  const input = parsed.data
  const db = getAdminDB()

  const [deal] = await db.select().from(partnership)
    .where(and(eq(partnership.id, id), eq(partnership.hostOrganizationId, org.id))).limit(1)
  if (!deal) throw createError({ statusCode: 404, statusMessage: 'Partner not found' })

  if (input.agreement?.cancellationScale) {
    const s = input.agreement.cancellationScale
    const sorted = [...s].sort((a, b) => b.minDaysBefore - a.minDaysBefore)
    if (sorted.at(-1)!.minDaysBefore !== 0) throw createError({ statusCode: 400, statusMessage: 'The scale needs a step from 0 days' })
    if (new Set(s.map(t => t.minDaysBefore)).size !== s.length) throw createError({ statusCode: 400, statusMessage: 'Each step needs its own number of days' })
    input.agreement.cancellationScale = sorted
  }
  if (input.profile?.whatsappContact) {
    const phone = normalisePhone(input.profile.whatsappContact)
    if (!phone) throw createError({ statusCode: 400, statusMessage: 'That WhatsApp number does not look right' })
    input.profile.whatsappContact = phone
  }

  // While WhatsApp is on, a tap from this number can cancel and refund a booking (#507, D282): changing it asks for
  // what every refund does (D61, D84)
  if (input.profile?.whatsappContact !== undefined && whatsappOn()) {
    const [now] = await db.select({ phone: partnerProfile.whatsappContact }).from(partnerProfile).where(eq(partnerProfile.organizationId, deal.partnerOrganizationId)).limit(1)
    const [me] = await db.select({ on: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, user.id)).limit(1)
    if ((now?.phone ?? null) !== input.profile.whatsappContact && !me?.on) throw createError({ statusCode: 403, statusMessage: 'Two-step sign-in required to change this number', message: 'Turn on two-step sign-in in Settings → Security first: a tap from this number can refund a guest' })
  }

  await db.transaction(async (tx) => {
    if (input.name) await tx.update(organization).set({ name: input.name }).where(eq(organization.id, deal.partnerOrganizationId))
    if (input.agreement && Object.keys(input.agreement).length) await tx.update(partnership).set(input.agreement).where(eq(partnership.id, deal.id))
    if (input.profile && Object.keys(input.profile).length) {
      await tx.insert(partnerProfile).values({ organizationId: deal.partnerOrganizationId, partnerType: input.profile.partnerType ?? 'other', ...input.profile })
        .onConflictDoUpdate({ target: partnerProfile.organizationId, set: input.profile })
    }
  })

  await logAuditEvent({
    userId: user.id, category: 'catalogue', action: 'partner.update', targetType: 'partnership', targetId: deal.id, status: 'success',
    // Field names only: no contact numbers or payout codes in the audit log
    details: JSON.stringify({ host: org.slug, name: !!input.name, agreement: Object.keys(input.agreement ?? {}), profile: Object.keys(input.profile ?? {}) })
  })
  // Guests see the change on their next page load (#177)
  await clearPublicCaches()
  return { ok: true }
})
