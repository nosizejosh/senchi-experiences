import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { bookingByLink } from '../../../../../booking/server/utils/bookingByLink'
import { aroundView } from '../../../utils/aroundData'

/**
 * GET /api/bookings/:code/around?token=… — People around for one trip (#935,
 * D387), with the booking's signed token; 404 for a wrong code and a wrong
 * token alike. Holds nothing of other guests until this one has turned it on
 * and their days are open. 120 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`around-read:${clientIp(event)}`, 120, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  setHeader(event, 'cache-control', 'no-store')
  return await aroundView(await bookingByLink(event, getQuery(event).token))
})
