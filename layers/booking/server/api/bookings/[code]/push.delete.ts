import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { booking, pushSubscription } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { endedPhone } from '../../../utils/pushReminders'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../shared/utils/holds'
import { checkBookingToken } from '../../../utils/bookingLink'

const body = z.object({
  token: z.string().min(10).max(200),
  endpoint: z.string().max(1000)
})

/**
 * DELETE /api/bookings/:code/push — public with the booking page's signed
 * token: "Turn off" for this phone (#246, D149). Ends its subscription for
 * this booking and clears its push address and keys; nothing more is sent to it. Always answers { on: false },
 * so it doesn't tell whether that phone was subscribed. Wrong code or token: 404.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-push:${clientIp(event)}`, 10, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  setHeader(event, 'cache-control', 'no-store')
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code) || !parsed.success) throw notFound()
  const db = getAdminDB()
  const [b] = await db.select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, parsed.data.token)) throw notFound()
  await db.update(pushSubscription).set(endedPhone('off'))
    .where(and(eq(pushSubscription.bookingId, b.id), eq(pushSubscription.endpoint, parsed.data.endpoint), isNull(pushSubscription.endedAt)))
  return { on: false }
})
