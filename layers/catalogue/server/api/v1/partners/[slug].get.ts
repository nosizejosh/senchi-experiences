/** GET /api/v1/partners/:slug — public (#118): one partner and its published products */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!PUBLIC_SLUG.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Partner not found' })
  const origin = geoSite(event).origin
  const { partners, experiences } = await loadGeoRecords()
  const p = partners.find(x => x.slug === slug)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'Partner not found' })
  setHeader(event, 'cache-control', 'public, max-age=300')
  return { ...v1Partner(p, origin), experiences: experiences.filter(e => e.partnerSlug === slug).map(e => v1Experience(e, origin)) }
})
