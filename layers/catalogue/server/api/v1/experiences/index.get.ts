const KINDS = new Set(['experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on'])

/** GET /api/v1/experiences — public (#118): published experiences and stays, optionally of one kind */
export default defineEventHandler(async (event) => {
  const kind = getQuery(event).kind
  if (kind !== undefined && (typeof kind !== 'string' || !KINDS.has(kind))) {
    throw createError({ statusCode: 400, statusMessage: 'kind is one of experience, meal, day_pass, stay_night, transfer or add_on.' })
  }
  setHeader(event, 'cache-control', 'public, max-age=300')
  const origin = geoSite(event).origin
  const { experiences } = await loadGeoRecords()
  return { experiences: experiences.filter(e => !kind || (e.kind ?? 'experience') === kind).map(e => v1Experience(e, origin)) }
})
