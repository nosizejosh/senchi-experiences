/**
 * GET /api/v1/experiences/:slug — public (#118): one published product with
 * its schedule and what's on file about who runs it. Reads the site's own
 * public API without cookies, so a draft is never returned.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!PUBLIC_SLUG.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const e = await $fetch<Parameters<typeof v1ExperienceDetail>[0] & { draft?: boolean }>(`/api/experiences/${slug}`).catch(() => null)
  if (!e || e.draft) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  setHeader(event, 'cache-control', 'public, max-age=300')
  return v1ExperienceDetail(e, geoSite(event).origin)
})
