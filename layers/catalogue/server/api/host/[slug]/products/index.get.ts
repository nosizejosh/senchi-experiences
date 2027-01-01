import { getTaxSettings } from '../../../../utils/taxSettings'
import { taxesFor } from '../../../../../shared/utils/tax'
import { and, eq, gte, sql } from 'drizzle-orm'
import { organization, partnership, product, productSaveDay } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { priceVaries } from '../../../../../shared/utils/stayRates'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { feeRate, PAYSTACK_RULES } from '../../../../../../booking/shared/utils/termsFeesRules'

/** GET /api/host/:slug/products — the host's catalogue with prices and publishing state (#28) */
export default defineEventHandler(async (event) => {
  const { org, canEdit } = await requireHostAccess(event)
  // Margins are after taxes (#549, D215)
  const taxSettings = (await getTaxSettings()).settings
  // Paystack's fee from System → Payments (#659)
  const fee = feeRate(await rulesNow(PAYSTACK_RULES))
  const rows = await getAdminDB()
    .select({
      id: product.id, slug: product.slug, name: product.name, kind: product.kind, status: product.status,
      bookingMode: product.bookingMode, priceBasis: product.priceBasis,
      netRatePesewas: product.netRatePesewas, weekendRatePesewas: product.weekendRatePesewas, peakRatePesewas: product.peakRatePesewas, publicPricePesewas: product.publicPricePesewas, markupPercent: product.markupPercent,
      guestPricePesewas: product.guestPricePesewas, weekendGuestPricePesewas: product.weekendGuestPricePesewas, peakGuestPricePesewas: product.peakGuestPricePesewas, peakDates: product.peakDates, tripPriced: product.tripPriced, rateIsEstimate: product.rateIsEstimate,
      rateInWriting: product.rateInWriting, termsOnFile: product.termsOnFile, testedOn: product.testedOn,
      needsLicence: product.needsLicence, licenceOnFile: product.licenceOnFile, requiredChecks: product.requiredChecks, supplierId: product.supplierOrganizationId,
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

  // The partners' checks this host keeps (#136): "ready" means in date today, as publishing does
  const kept = await keptChecks(org.id, rows.filter(r => r.partnershipId).map(r => r.supplierId))
  const today = ghanaToday()
  // Not signed by both yet (#1105): asked only of what isn't on sale
  const unsigned = await agreementBlocks(rows.filter(r => r.status !== 'published'))
  return {
    canEdit,
    products: rows.map(({ supplierId, weekendRatePesewas: _w, peakRatePesewas: _p, weekendGuestPricePesewas, peakGuestPricePesewas, peakDates, ...r }) => ({
      ...r,
      priceFrom: priceVaries({ tripPriced: r.tripPriced, weekendGuestPricePesewas, peakGuestPricePesewas, peakDates }),
      saves30: savesOf.get(r.id) ?? 0,
      margin: marginPesewas({ rateBasis: r.rateBasis ?? 'net_rate', netRatePesewas: r.netRatePesewas, publicPricePesewas: r.publicPricePesewas, markupPercent: r.markupPercent, commissionPercent: r.commissionPercent }, taxesFor(r.kind, taxSettings), fee),
      blockers: [
        ...publishBlockers({ ...r, licenceOnFile: true, testedOn: r.testedOn ?? null }),
        ...(r.partnershipId ? checkBlockers(r, kept.get(supplierId) ?? [], today) : ownProductProblems(r)),
        ...(unsigned.has(r.id) ? [unsigned.get(r.id)!] : [])
      ]
    }))
  }
})
