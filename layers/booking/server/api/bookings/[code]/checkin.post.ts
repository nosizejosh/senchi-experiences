import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../shared/utils/holds'
import { checkBookingToken } from '../../../utils/bookingLink'
import { bookedFor, guestCheckin } from '../../../utils/liveTrip'
import { BookingError } from '../../../utils/submitBooking'

const body = z.object({
  token: z.string().min(10).max(200),
  line: z.string().uuid(),
  /** tap (I'm here) or noticed (the phone was within 300 m; the position stays on the phone, D206) */
  how: z.enum(['tap', 'noticed']).optional(),
  /** Take back the guest's own check-in, within 2 minutes */
  undo: z.string().uuid().optional()
}).strict()

/**
 * POST /api/bookings/:code/checkin — public with the booking's signed token
 * (#132, D206). The guest checks in at a stop, or takes it back. Takes no
 * position: a position in the body is refused (400). Only on the trip's
 * day, never on a pick-up (409). Wrong code or token: 404. 20 a minute per
 * address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-checkin:${clientIp(event)}`, 20, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code)) throw notFound()
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say which stop.' })
  const [row] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!row || !checkBookingToken(row.id, parsed.data.token)) throw notFound()
  setHeader(event, 'cache-control', 'no-store')
  const b = await bookedFor(row.id)
  if (!b) throw notFound()
  try {
    return await guestCheckin(b, parsed.data)
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
