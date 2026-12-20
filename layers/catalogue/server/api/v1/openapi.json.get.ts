import { rulesNow } from '~~/server/utils/ruleSettings'
import { BOOKING_RULES, bookingWords } from '../../../../booking/shared/utils/bookingRules'

/** GET /api/v1/openapi.json — public (#118): the OpenAPI 3.1 description of v1, saying the numbers System → Bookings sets (#657) */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'public, max-age=300')
  return openApiSpec(geoSite(event).origin, bookingWords(await rulesNow(BOOKING_RULES)))
})
