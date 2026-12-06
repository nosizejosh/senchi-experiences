import type { H3Event } from 'h3'
import { asc, eq, ne } from 'drizzle-orm'
import { organization, partnerProfile, product, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'

/**
 * Everything the sitemap, robots.txt and llms.txt may show (#27, #117):
 * themes that aren't hidden, published products, and partners with at least
 * one published product. The same rules as the public pages (docs/code/22),
 * so drafts and placeholder partners such as "Launch driver" never appear.
 * Cached for ten minutes; publishing shows up within that time.
 */
export const loadGeoRecords = defineCachedFunction(async (): Promise<GeoRecords> => {
  const db = getAdminDB()
  const themeRows = await db
    .select({ slug: theme.slug, name: theme.name, status: theme.status, content: theme.content, updatedAt: theme.updatedAt })
    .from(theme)
    .where(ne(theme.status, 'hidden'))
    .orderBy(asc(theme.sortOrder), asc(theme.name))

  const productRows = await db
    .select({
      slug: product.slug,
      name: product.name,
      kind: product.kind,
      description: product.description,
      priceBasis: product.priceBasis,
      guestPricePesewas: product.guestPricePesewas,
      included: product.included,
      excluded: product.excluded,
      photos: product.photos,
      meetingPoint: product.meetingPoint,
      durationMinutes: product.durationMinutes,
      minGuests: product.minGuests,
      maxGuests: product.maxGuests,
      minNights: product.minNights,
      noticeHours: product.noticeHours,
      bookingMode: product.bookingMode,
      updatedAt: product.updatedAt,
      partnerName: organization.name,
      partnerSlug: organization.slug,
      partnerType: partnerProfile.partnerType
    })
    .from(product)
    .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .leftJoin(partnerProfile, eq(partnerProfile.organizationId, product.supplierOrganizationId))
    .where(eq(product.status, 'published'))
    .orderBy(asc(product.name), asc(product.createdAt))

  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
  const themes: GeoTheme[] = themeRows.map((t) => {
    const c = (t.content ?? {}) as Record<string, unknown>
    const faqs = Array.isArray(c.faqs) ? (c.faqs as unknown[]).filter((f): f is { q: string, a: string } => !!f && typeof (f as { q?: unknown }).q === 'string' && typeof (f as { a?: unknown }).a === 'string') : []
    return { slug: t.slug, name: t.name, status: t.status as GeoTheme['status'], tagline: str(c.tagline), summary: str(c.summary), faqs, updatedAt: t.updatedAt.toISOString() }
  })

  // The public page /experiences/<slug> shows the oldest product with a slug, so list each slug once
  const seen = new Set<string>()
  const experiences: GeoExperience[] = []
  const partners = new Map<string, GeoPartner>()
  for (const p of productRows) {
    if (seen.has(p.slug)) continue
    seen.add(p.slug)
    const updatedAt = p.updatedAt.toISOString()
    experiences.push({ ...p, included: p.included ?? [], excluded: p.excluded ?? [], photos: p.photos ?? [], updatedAt })
    const had = partners.get(p.partnerSlug)
    if (!had) partners.set(p.partnerSlug, { slug: p.partnerSlug, name: p.partnerName, partnerType: p.partnerType ?? 'other', updatedAt })
    else if (updatedAt > had.updatedAt) had.updatedAt = updatedAt
  }
  return { themes, experiences, partners: [...partners.values()].sort((a, b) => a.name.localeCompare(b.name)) }
}, { name: 'geo-records', maxAge: 600, swr: true })

/** The site's public origin: NUXT_APP_URL when set, else the request's own */
export function geoSite(event: H3Event): GeoSite {
  const pub = useRuntimeConfig(event).public
  return {
    origin: trimOrigin((pub.baseURL as string | undefined) || getRequestURL(event).origin),
    appName: (pub.appName as string | undefined) || 'Senchi Experiences',
    bookingOpen: !!pub.bookingOpen,
    bookingOpensText: (pub.bookingOpensText as string | undefined) || 'February 2027'
  }
}
