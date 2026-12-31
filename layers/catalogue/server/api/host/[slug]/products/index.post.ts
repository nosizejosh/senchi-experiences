import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { partnership, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '~~/layers/activity/server/utils/trace'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { meetAtTheirGate } from '../../../../../../gates/server/utils/gates'
import { PERCENT_RULES } from '../../../../../shared/utils/percentRules'

/**
 * POST /api/host/:slug/products — a new draft product (#28), supplied by a
 * partner under one of this host's partnerships, or by the host itself
 * (partnershipId null). Starts as a draft with its rate an estimate.
 */
const body = z.object({
  partnershipId: z.string().uuid().nullable(),
  name: z.string().trim().min(3).max(100),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,58}$/, 'Lowercase letters, numbers and dashes'),
  kind: z.enum(['experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on']),
  priceBasis: z.enum(['per_person', 'group', 'car', 'night']),
  bookingMode: z.enum(['instant', 'on_request', 'quote']).default('on_request')
})

export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the form' })
  const input = parsed.data
  const db = getAdminDB()

  let supplierId = org.id
  if (input.partnershipId) {
    const [deal] = await db.select().from(partnership)
      .where(and(eq(partnership.id, input.partnershipId), eq(partnership.hostOrganizationId, org.id))).limit(1)
    if (!deal) throw createError({ statusCode: 404, statusMessage: 'Partner not found' })
    supplierId = deal.partnerOrganizationId
  }
  const [taken] = await db.select({ id: product.id }).from(product)
    .where(and(eq(product.organizationId, org.id), eq(product.slug, input.slug))).limit(1)
  if (taken) throw createError({ statusCode: 409, statusMessage: `A product already uses ${input.slug}` })

  const row = await db.transaction(async (tx) => {
    const [made] = await tx.insert(product).values({
    organizationId: org.id,
    supplierOrganizationId: supplierId,
    partnershipId: input.partnershipId,
    slug: input.slug,
    name: input.name,
    kind: input.kind,
    priceBasis: input.priceBasis,
    bookingMode: input.bookingMode,
    markupPercent: (await rulesNow(PERCENT_RULES)).markupStart
  }).returning({ id: product.id })
    // Guests meet at the partner's gate from the start, once it has one (#1307, D484)
    await meetAtTheirGate(tx, made!.id)
    return made
  })

  await trace({ action: 'product.create', userId: user.id, subject: { type: 'product', id: row!.id }, facts: { host: org.slug, slug: input.slug } })
  // Guests see the change on their next page load (#177)
  await clearPublicCaches()
  return { id: row!.id }
})
