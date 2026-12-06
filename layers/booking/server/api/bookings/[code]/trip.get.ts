import { eq } from 'drizzle-orm'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../shared/utils/holds'
import { TRIP_STATUSES } from '../../../../shared/utils/tripCard'
import { checkBookingToken } from '../../../utils/bookingLink'
import { tripToken } from '../../../utils/tripLink'

/**
 * GET /api/bookings/:code/trip?token=… — the trip card's link for a booked
 * trip (#287, D66), for Plan it with your group. Needs the booking's own
 * signed token (404 for a wrong code or token, as the booking page); a
 * booking that isn't booked yet (held, a request, let go) has no trip card
 * (409). Answers `{ path }`, the card's address on this site.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`trip-link:${clientIp(event)}`, 30, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const token = getQuery(event).token as string | undefined
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code)) throw notFound()
  const [b] = await getAdminDB().select({ id: booking.id, status: booking.status }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, token)) throw notFound()
  if (!TRIP_STATUSES.has(b.status)) throw createError({ statusCode: 409, statusMessage: 'The trip card is ready once you\'re booked.' })
  setHeader(event, 'cache-control', 'no-store')
  return { path: `/t/${tripToken(code, b.id)}` }
})
