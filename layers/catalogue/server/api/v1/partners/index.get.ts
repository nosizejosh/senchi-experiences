/** GET /api/v1/partners — public (#118): partners with at least one published product */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'public, max-age=300')
  const origin = geoSite(event).origin
  const { partners } = await loadGeoRecords()
  return { partners: partners.map(p => v1Partner(p, origin)) }
})
