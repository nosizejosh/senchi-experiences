import { and, eq, gte, sql } from 'drizzle-orm'
import { organization, partnership, product, productSaveDay } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'

/** GET /api/host/:slug/products — the host's catalogue with prices and publishing state (#28) */
export default defineEventHandler(async (event) => {
  const { org, canEdit } = await requireHostAccess(event)
  const rows = await getAdminDB()
    .select({
      id: product.id, slug: product.slug, name: product.name, kind: product.kind, status: product.status,
      bookingMode: product.bookingMode, priceBasis: product.priceBasis,
      netRatePesewas: product.netRatePesewas, publicPricePesewas: product.publicPricePesewas, markupPercent: product.markupPercent,
      guestPricePesewas: product.guestPricePesewas, rateIsEstimate: product.rateIsEstimate,
      rateInWriting: product.rateInWriting, termsOnFile: product.termsOnFile, testedOn: product.testedOn,
      needsLicence: product.needsLicence, licenceOnFile: product.licenceOnFile,
      supplierName: organization.name, partnershipId: product.partnershipId, partnershipStatus: partnership.status,
      rateBasis: partnership.rateBasis, commissionPercent: partnership.commissionPercent
    })
    .from(product)
    .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .leftJoin(partnership, eq(partnership.id, product.partnershipId))
    .where(eq(product.organizationId, org.id))
    .orderBy(organization.name, product.name)

  // Guests' hearts in the last 30 days (#229, D51): counts only, nothing about who
  const since = new Date(Date.now() - 30 * 864e5).toLocaleDateString('en-CA', { timeZone: 'Africa/Accra' })
  const saves = await getAdminDB()
    .select({ productId: productSaveDay.productId, saves: sql<number>`sum(${productSaveDay.saves})::int` })
    .from(productSaveDay)
    .where(and(eq(productSaveDay.organizationId, org.id), gte(productSaveDay.onDate, since)))
    .groupBy(productSaveDay.productId)
  const savesOf = new Map(saves.map(x => [x.productId, x.saves]))

  return {
    canEdit,
    products: rows.map(r => ({
      ...r,
      saves30: savesOf.get(r.id) ?? 0,
      margin: marginPesewas({ rateBasis: r.rateBasis ?? 'net_rate', netRatePesewas: r.netRatePesewas, publicPricePesewas: r.publicPricePesewas, markupPercent: r.markupPercent, commissionPercent: r.commissionPercent }),
      blockers: publishBlockers({ ...r, testedOn: r.testedOn ?? null })
    }))
  }
})
