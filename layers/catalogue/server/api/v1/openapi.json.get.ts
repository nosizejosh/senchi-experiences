import { bookingWordsNow } from '../../../../booking/server/utils/bookingWords'

/** GET /api/v1/openapi.json — public (#118): the OpenAPI 3.1 description of v1, saying the numbers System → Bookings sets (#657) */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'public, max-age=300')
  return openApiSpec(geoSite(event).origin, await bookingWordsNow())
})
