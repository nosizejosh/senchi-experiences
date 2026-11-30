import { and, eq, ne } from 'drizzle-orm'
import { policyPreset, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'

/**
 * GET /api/themes/:slug — public (#25). One bookable or interest-list theme
 * with everything its page needs: tokens, wording, FAQs, bundle labels.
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

  // The policy the theme sells under, as guests read it (PRD Policies)
  const [policy] = row.policyPresetSlug
    ? await getAdminDB().select({ name: policyPreset.name, depositPercent: policyPreset.depositPercent, wording: policyPreset.wording })
      .from(policyPreset).where(eq(policyPreset.slug, row.policyPresetSlug)).limit(1)
    : []

  return {
    slug: row.slug,
    name: row.name,
    status: row.status,
    bookingMode: row.bookingMode,
    policyPresetSlug: row.policyPresetSlug,
    policy: policy ?? null,
    groupSize: row.groupSize,
    // Labels only: prices come from the pricing engine, never from here
    bundle: (row.defaultBundle ?? []).map(item => ({ product: item.product, label: item.label, booking: item.booking })),
    addOns: row.addOns,
    upsell: row.upsell,
    photoSet: row.photoSet,
    tokens: safeTokens(row.tokens),
    content: row.content
  }
}, {
  name: 'theme-by-slug',
  maxAge: 300,
  swr: true,
  getKey: event => getRouterParam(event, 'slug') ?? ''
})
