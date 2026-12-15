import { asc, eq, ilike, or } from 'drizzle-orm'
import { organization, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireThemeAdmin } from '../../utils/themeAdmin'

/**
 * GET /api/admin/theme-products?q= — sys-admins only (#124). Products in
 * every host's catalogue whose name or address matches, for a theme's default
 * bundle and add-ons (themes are platform-wide, D24). Names, addresses, the
 * supplier and whether it's published: never rates or partner terms.
 */
export default defineEventHandler(async (event) => {
  await requireThemeAdmin(event)
  const q = String(getQuery(event).q ?? '').trim().slice(0, 60)
  if (q.length < 2) return []
  const like = `%${q.replace(/[%_\\]/g, m => `\\${m}`)}%`
  return await getAdminDB()
    .select({ slug: product.slug, name: product.name, kind: product.kind, status: product.status, bookingMode: product.bookingMode, supplier: organization.name, supplierSlug: organization.slug })
    .from(product)
    .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .where(or(ilike(product.name, like), ilike(product.slug, like)))
    .orderBy(asc(product.name))
    .limit(12)
})
