import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../shared/utils/holds'
import { checkBookingToken } from '../../../utils/bookingLink'
import { bookedFor, setShare } from '../../../utils/liveTrip'
import { BookingError } from '../../../utils/submitBooking'

const body = z.object({ token: z.string().min(10).max(200), on: z.boolean() })

/**
 * POST /api/bookings/:code/share — public with the booking's signed token
 * (#132, D207). { on: true } opens the family link (or gives back the open
 * one); { on: false } stops it at once. Not for a surprise or a trip that
 * is over (409). Wrong code or token: 404. 10 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-share:${clientIp(event)}`, 10, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code)) throw notFound()
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say on or off.' })
  const [row] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!row || !checkBookingToken(row.id, parsed.data.token)) throw notFound()
  setHeader(event, 'cache-control', 'no-store')
  const b = await bookedFor(row.id)
  if (!b) throw notFound()
  try {
    return await setShare(b, parsed.data.on)
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
