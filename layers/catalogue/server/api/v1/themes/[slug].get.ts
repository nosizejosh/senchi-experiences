/**
 * GET /api/v1/themes/:slug — public (#118): one occasion with its policy,
 * suggested stops and guest prices. Reads the site's own public theme API
 * (no cookies, so never a preview) and keeps only v1's fields.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!PUBLIC_SLUG.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Occasion not found' })
  const t = await $fetch<Parameters<typeof v1ThemeDetail>[0]>(`/api/themes/${slug}`).catch(() => null)
  if (!t) throw createError({ statusCode: 404, statusMessage: 'Occasion not found' })
  setHeader(event, 'cache-control', 'public, max-age=300')
  return v1ThemeDetail(t, geoSite(event).origin)
})
