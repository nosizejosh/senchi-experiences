import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { bookingByLink } from '../../../../../booking/server/utils/bookingByLink'
import { huntCard } from '../../../utils/huntCard'

/**
 * GET /api/hunt-tickets/:code?token=… — with the booking's signed token
 * (#1336): the card at the top of a booking with tickets to a public hunt,
 * waiting, going ahead, moved or off. `{ card: null }` for any other booking.
 * A wrong code or token: 404. 120 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`hunt-card:${clientIp(event)}`, 120, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  setHeader(event, 'cache-control', 'no-store')
  return { card: await huntCard(await bookingByLink(event, getQuery(event).token)) }
})
