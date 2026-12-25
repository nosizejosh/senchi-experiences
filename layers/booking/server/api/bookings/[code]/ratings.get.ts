import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { bookingByLink, guestRatings } from '../../../utils/bookingByLink'
import { ratingsOf } from '../../../utils/ratings'

/**
 * GET /api/bookings/:code/ratings?token=… — public with the booking's signed
 * token (#742, D334): whether the trip can be rated now, each stop and what
 * this booking gave it. Wrong code or token: 404. 60 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-ratings:${clientIp(event)}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const id = await bookingByLink(event, getQuery(event).token)
  setHeader(event, 'cache-control', 'no-store')
  return guestRatings(await ratingsOf(id))
})
