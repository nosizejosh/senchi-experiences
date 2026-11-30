import { and, asc, eq } from 'drizzle-orm'
import { organization, partnerProfile, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'

/**
 * GET /api/experiences/:slug — public (#26). One published product: what it
 * is, who runs it, what's included and its guest price (set by the pricing
 * engine; never the partner's net rate). A sys-admin can preview a draft
 * with ?preview=1. Net rates, partnership terms and estimate notes are
 * never returned (D8, D24).
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!PUBLIC_SLUG.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const preview = await canPreviewDrafts(event)

  const [row] = await getAdminDB()
    .select({
      slug: product.slug,
      kind: product.kind,
      name: product.name,
      description: product.description,
      priceBasis: product.priceBasis,
      guestPricePesewas: product.guestPricePesewas,
      included: product.included,
      excluded: product.excluded,
      meetingPoint: product.meetingPoint,
      durationMinutes: product.durationMinutes,
      minGuests: product.minGuests,
      maxGuests: product.maxGuests,
      noticeHours: product.noticeHours,
      bookingMode: product.bookingMode,
      status: product.status,
      partnerName: organization.name,
      partnerSlug: organization.slug,
      partnerType: partnerProfile.partnerType
    })
    .from(product)
    .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .leftJoin(partnerProfile, eq(partnerProfile.organizationId, product.supplierOrganizationId))
    .where(preview ? eq(product.slug, slug) : and(eq(product.slug, slug), eq(product.status, 'published')))
    .orderBy(asc(product.createdAt))
    .limit(1)

  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const { status, ...rest } = row
  return { ...rest, draft: status !== 'published' }
})
