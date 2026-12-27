import { eq } from 'drizzle-orm'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../../shared/utils/holds'
import { checkBookingToken } from '../../../../utils/bookingLink'
import { BookingError } from '../../../../utils/submitBooking'
import { changeOffers } from '../../../../utils/weatherChanges'

/**
 * GET /api/bookings/:code/weather-change?token=…&product=…&day=… — public
 * with the booking's signed token (#590, D261). The priced choices for one
 * weather-hit stop: the next day (and why not, when it isn't open) and up to
 * three indoor swaps, each with the difference worked out by the server.
 * Nothing is held or changed. Wrong code or token: 404. 30 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-change-offers:${clientIp(event)}`, 30, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const q = getQuery(event)
  const product = String(q.product ?? '')
  const day = Number(q.day ?? 0)
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code) || !/^[a-z0-9-]{2,80}$/.test(product) || !Number.isInteger(day) || day < 0 || day > 60) throw notFound()
  const [b] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, q.token as string | undefined)) throw notFound()
  setHeader(event, 'cache-control', 'no-store')
  try {
    const o = await changeOffers(b.id, { product, day })
    return { why: o.why, shares: o.shares, nextDay: o.nextDay, nextDayWhy: o.nextDayWhy, nextDayWaits: o.nextDayWaits, swaps: o.swaps }
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
