import { eq } from 'drizzle-orm'
import { organization, partnership, product } from '~~/server/database/schema'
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

  return {
    canEdit,
    products: rows.map(r => ({
      ...r,
      margin: marginPesewas({ rateBasis: r.rateBasis ?? 'net_rate', netRatePesewas: r.netRatePesewas, publicPricePesewas: r.publicPricePesewas, markupPercent: r.markupPercent, commissionPercent: r.commissionPercent }),
      blockers: publishBlockers({ ...r, testedOn: r.testedOn ?? null })
    }))
  }
})
