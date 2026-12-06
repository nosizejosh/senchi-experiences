/** GET /api/v1/themes — public (#118): every bookable or coming-soon occasion */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'public, max-age=300')
  const origin = geoSite(event).origin
  const { themes } = await loadGeoRecords()
  return { themes: themes.map(t => v1ThemeSummary(t, origin)) }
})
