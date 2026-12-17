import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../shared/utils/holds'
import { checkBookingToken } from '../../../utils/bookingLink'
import { BookingError } from '../../../utils/submitBooking'
import { guestWeatherChoice } from '../../../utils/weatherPlans'

const body = z.object({
  token: z.string().min(10).max(200),
  product: z.string().regex(/^[a-z0-9-]{2,80}$/),
  /** Which day of the trip the stop is on (0 = the first), for a product on two days */
  day: z.number().int().min(0).max(30).default(0),
  /** Keep the stop's time: no more suggestions for it */
  keep: z.literal(true).optional(),
  /** Ask the partner to move it to this departure the same day */
  to: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional()
}).refine(b => !!b.keep !== !!b.to, 'keep or to')

/**
 * POST /api/bookings/:code/weather — public with the booking's signed token
 * (#135, D181). The guest's answer to a weather warning on one stop: keep its
 * time, or ask the partner to move it to another departure that day with
 * room, once. Nothing moves until the partner says yes. Wrong code or
 * token: 404; not over the line, asked before, the day started, no partner
 * to answer, or the departure full, too soon or clashing: 409. 20 a minute
 * per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-weather:${clientIp(event)}`, 20, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code)) throw notFound()
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say whether to keep the time or which time to move to.' })
  const [b] = await getAdminDB().select({ id: booking.id, organizationId: booking.organizationId, code: booking.code, status: booking.status }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, parsed.data.token)) throw notFound()
  setHeader(event, 'cache-control', 'no-store')
  try {
    return await guestWeatherChoice(b, { product: parsed.data.product, day: parsed.data.day }, parsed.data.keep ? { keep: true } : { to: parsed.data.to! })
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
