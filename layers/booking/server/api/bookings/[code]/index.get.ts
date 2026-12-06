import { eq } from 'drizzle-orm'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../shared/utils/holds'
import { bookingView } from '../../utils/bookingView'
import { checkBookingToken } from '../../utils/bookingLink'

/**
 * GET /api/bookings/:code?token=… — public with the booking's signed token
 * (TRD T4). The booking page polls this after checkout: it reads the status
 * the server set and never changes it. A wrong code or token both answer
 * 404, so neither can be guessed one at a time. Rate-limited per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-read:${clientIp(event)}`, 120, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const token = getQuery(event).token as string | undefined
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code)) throw notFound()
  const [b] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, token)) throw notFound()
  setHeader(event, 'cache-control', 'no-store')
  return bookingView(b.id)
})
