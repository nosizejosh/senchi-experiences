import { and, asc, eq } from 'drizzle-orm'
import { organization, partnership, product, scheduleException, scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'

import { bookableThemesWith } from '../../../../../../themes/server/utils/themeAdmin'

/** GET /api/host/:slug/products/:id — one product with its schedule and publishing checks (#28), and the bookable themes whose bundle names it (#428) */
export default defineEventHandler(async (event) => {
  const { org, canEdit } = await requireHostAccess(event)
  const id = routeId(event)
  const db = getAdminDB()
  const [p] = await db.select().from(product).where(and(eq(product.id, id), eq(product.organizationId, org.id))).limit(1)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'Product not found' })

  const [supplier] = await db.select({ name: organization.name, slug: organization.slug }).from(organization).where(eq(organization.id, p.supplierOrganizationId)).limit(1)
  const [deal] = p.partnershipId
    ? await db.select({ id: partnership.id, rateBasis: partnership.rateBasis, commissionPercent: partnership.commissionPercent, status: partnership.status, cancellationScale: partnership.cancellationScale })
      .from(partnership).where(eq(partnership.id, p.partnershipId)).limit(1)
    : []
  const rules = await db.select().from(scheduleRule).where(eq(scheduleRule.productId, p.id)).orderBy(asc(scheduleRule.validFrom))
  const exceptions = await db.select().from(scheduleException).where(eq(scheduleException.productId, p.id)).orderBy(asc(scheduleException.onDate))

  const rateBasis = deal?.rateBasis ?? 'net_rate'
  return {
    canEdit,
    product: p,
    supplier,
    partnership: deal ?? null,
    rateBasis,
    margin: marginPesewas({ rateBasis, netRatePesewas: p.netRatePesewas, publicPricePesewas: p.publicPricePesewas, markupPercent: p.markupPercent, commissionPercent: deal?.commissionPercent }),
    blockers: publishBlockers({ ...p, partnershipStatus: deal?.status ?? null }),
    rules,
    exceptions,
    /** Unpublishing it leaves these bookable occasions with an unpriced stop (#428, D135) */
    bookableThemes: await bookableThemesWith(p.slug, p.id)
  }
})
