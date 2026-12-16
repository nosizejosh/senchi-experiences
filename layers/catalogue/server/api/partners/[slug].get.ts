import { and, asc, eq, isNull } from 'drizzle-orm'
import { organization, partnerCheck, partnerProfile, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'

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
    .select({ slug: product.slug, name: product.name, kind: product.kind, bookingMode: product.bookingMode, guestPricePesewas: product.guestPricePesewas, priceBasis: product.priceBasis, status: product.status })
    .from(product)
    .where(preview ? eq(product.supplierOrganizationId, partner.id) : and(eq(product.supplierOrganizationId, partner.id), eq(product.status, 'published')))
    .orderBy(asc(product.name))

  if (!products.length && !preview) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const kept = await db.select({ kind: partnerCheck.kind, expiresOn: partnerCheck.expiresOn }).from(partnerCheck)
    .where(and(eq(partnerCheck.partnerOrganizationId, partner.id), isNull(partnerCheck.archivedAt)))
  const { checks } = trustFacts({ testedOn: null, needsLicence: false, requiredChecks: [], checks: kept }, new Date().toISOString().slice(0, 10))
  const { id: _id, ...publicPartner } = partner
  return {
    ...publicPartner,
    checks,
    draft: !products.some(p => p.status === 'published'),
    products: products.map(({ status, ...p }) => ({ ...p, draft: status !== 'published' }))
  }
})
