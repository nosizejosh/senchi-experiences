import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm'
import { organization, partnerCheck, partnerProfile, product } from '~~/server/database/schema'
import { priceVaries } from '../../../shared/utils/stayRates'
import { getAdminDB } from '~~/server/utils/db-admin'
import { bookingModeNow } from '../../utils/instantPause'
import { starTotals } from '../../../../booking/server/utils/ratings'
import { partnerRating, ratingBrief } from '../../../../booking/shared/utils/ratings'

/**
 * GET /api/partners/:slug — public (#26). A partner's public page: name,
 * type and its published products. A partner with nothing published is 404
 * to guests (so placeholders like "Launch driver" never show), but a
 * sys-admin can preview it with ?preview=1. No contacts, documents, payout
 * details or agreement terms are returned; of the checks hosts keep (#136),
 * only each kind's guest sentence and expiry while in date.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!PUBLIC_SLUG.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const preview = await canPreviewDrafts(event)
  const db = getAdminDB()

  const [partner] = await db
    .select({ id: organization.id, name: organization.name, slug: organization.slug, partnerType: partnerProfile.partnerType })
    .from(organization)
    .innerJoin(partnerProfile, eq(partnerProfile.organizationId, organization.id))
    .where(and(eq(organization.slug, slug), eq(organization.isPartner, true)))
    .limit(1)
  if (!partner) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const products = await db
    .select({ id: product.id, slug: product.slug, name: product.name, kind: product.kind, bookingMode: bookingModeNow, guestPricePesewas: product.guestPricePesewas, weekendGuestPricePesewas: product.weekendGuestPricePesewas, peakGuestPricePesewas: product.peakGuestPricePesewas, peakDates: product.peakDates, tripPriced: product.tripPriced, priceBasis: product.priceBasis, status: product.status, hostId: product.organizationId })
    .from(product)
    .where(preview ? eq(product.supplierOrganizationId, partner.id) : and(eq(product.supplierOrganizationId, partner.id), and(eq(product.status, 'published'), ne(product.inStay, 'only'))))
    .orderBy(asc(product.name))

  if (!products.length && !preview) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  // Only what the hosts selling its published products keep (D166): never another host's record
  const hostIds = [...new Set(products.filter(x => x.status === 'published').map(x => x.hostId))]
  const kept = hostIds.length
    ? await db.select({ kind: partnerCheck.kind, expiresOn: partnerCheck.expiresOn }).from(partnerCheck)
      .where(and(eq(partnerCheck.partnerOrganizationId, partner.id), inArray(partnerCheck.organizationId, hostIds), isNull(partnerCheck.archivedAt)))
    : []
  const { checks } = trustFacts({ testedOn: null, needsLicence: false, requiredChecks: [], checks: kept }, new Date().toISOString().slice(0, 10))
  // Its products on sale, by the rules of each one's own page (#774, D464)
  const { rules, totals } = await starTotals(products.filter(p => p.status === 'published').map(p => p.id))
  const { id: _id, ...publicPartner } = partner
  return {
    ...publicPartner,
    checks,
    rating: partnerRating([...totals.values()].map(t => ratingBrief(t, rules))),
    draft: !products.some(p => p.status === 'published'),
    products: products.map(({ id, status, hostId: _host, weekendGuestPricePesewas, peakGuestPricePesewas, peakDates, tripPriced, ...p }) => ({ ...p, priceFrom: priceVaries({ tripPriced, weekendGuestPricePesewas, peakGuestPricePesewas, peakDates }), draft: status !== 'published', rating: ratingBrief(totals.get(id), rules) }))
  }
})
