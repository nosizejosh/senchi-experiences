import { and, eq, ne } from 'drizzle-orm'
import { theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { buildThemePage } from '../../utils/themePage'

/**
 * GET /api/themes/:slug — public (#25). One bookable or interest-list theme
 * with everything its page needs: tokens, wording, FAQs, and the bundle's
 * stops with their partner and guest price where the product is published.
 * Hidden or unknown themes are 404. Platform content only (D24, D27).
 */
const SLUG = /^[a-z0-9-]{2,60}$/

export default defineCachedEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!SLUG.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Theme not found' })

  const [row] = await getAdminDB()
    .select()
    .from(theme)
    .where(and(eq(theme.slug, slug), ne(theme.status, 'hidden')))
    .limit(1)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Theme not found' })

  return buildThemePage(row)
}, {
  name: 'theme-by-slug',
  maxAge: 300,
  swr: true,
  getKey: event => getRouterParam(event, 'slug') ?? ''
})
