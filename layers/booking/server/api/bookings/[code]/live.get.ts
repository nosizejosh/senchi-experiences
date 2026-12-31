import { eq } from 'drizzle-orm'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../shared/utils/holds'
import { checkBookingToken } from '../../../utils/bookingLink'
import { bookedFor, guestLive } from '../../../utils/liveTrip'

/**
 * GET /api/bookings/:code/live?token=… — public with the booking's signed
 * token (#132, D204). On the day of the trip: the stops with their times,
 * who runs each, a transfer partner's business number (and, when switched on and
 * entered, the driver's own name, number and car, #1289), every status tap and
 * the share link; `{ live: false }` on any other day or for a booking that
 * isn't booked. The page asks every 30 seconds while it is open. Wrong code
 * or token: 404. 60 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-live:${clientIp(event)}`, 60, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const token = getQuery(event).token as string | undefined
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code)) throw notFound()
  const [row] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!row || !checkBookingToken(row.id, token)) throw notFound()
  setHeader(event, 'cache-control', 'no-store')
  const b = await bookedFor(row.id)
  return b ? guestLive(b) : { live: false }
})
