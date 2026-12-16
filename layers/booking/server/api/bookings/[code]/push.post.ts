import { ECDH } from 'node:crypto'
import { and, count, eq, isNull, ne } from 'drizzle-orm'
import { z } from 'zod'
import { booking, pushSubscription } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { pushEndpointAllowed, pushSettings, sameSite } from '~~/server/utils/push'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../shared/utils/holds'
import { TRIP_STATUSES } from '../../../../shared/utils/tripCard'
import { checkBookingToken } from '../../../utils/bookingLink'

const body = z.object({
  token: z.string().min(10).max(200),
  subscription: z.object({
    endpoint: z.string().max(1000),
    keys: z.object({
      p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}=*$/),
      auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}=*$/)
    })
  })
})

/** The phone's key must be a real P-256 point, or every push to it would fail */
function validPhoneKey(k: string) {
  try {
    ECDH.convertKey(k.replace(/=+$/, ''), 'prime256v1', 'base64url', 'base64url', 'uncompressed')
    return true
  }
  catch {
    return false
  }
}

/** At most this many phones per booking: the organiser and a few of the group */
export const PHONES_PER_BOOKING = 6

/**
 * POST /api/bookings/:code/push — public with the booking page's signed
 * token (TRD T4): "Remind me on this phone" (#246, D149). Stores the
 * browser's push subscription for this booking. Only from this site's own
 * page (Origin; a script can send any Origin, so the protection is the next
 * rule), only to a known push service (no other address is ever called), only for a booked trip that hasn't happened. A repeat from the
 * same phone turns it back on. Wrong code or token: 404. Not set up: 503.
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
  const [b] = await db.select({ id: booking.id, organizationId: booking.organizationId, onDate: booking.onDate, status: booking.status }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, parsed.data.token)) throw notFound()
  // Only from a page on this site: a browser on another site can't send our Origin. (A script can send any Origin;
  // what keeps our server from calling other addresses is the push-service allowlist below.)
  // The site's own address, or the host this request came to (www, the Railway address)
  if (!sameSite(getHeader(event, 'origin'), geoSite(event).origin, getRequestHost(event, { xForwardedHost: true })) || getHeader(event, 'sec-fetch-site') === 'cross-site') {
    throw createError({ statusCode: 403, statusMessage: 'Reminders are turned on from the booking page.' })
  }
  if (pushSettings().missing.length) throw createError({ statusCode: 503, statusMessage: 'Reminders on this phone aren\'t available yet.' })
  const { endpoint, keys } = parsed.data.subscription
  if (!pushEndpointAllowed(endpoint) || !validPhoneKey(keys.p256dh)) throw createError({ statusCode: 400, statusMessage: 'This browser\'s reminders can\'t be used.' })
  const today = new Date().toISOString().slice(0, 10)
  if (!TRIP_STATUSES.has(b.status) || b.status === 'completed' || b.onDate < today) {
    throw createError({ statusCode: 409, statusMessage: 'Reminders are for a booked trip that hasn\'t happened yet.' })
  }

  // Live phones other than this one: a phone already on doesn't count against itself
  const [{ n }] = await db.select({ n: count() }).from(pushSubscription)
    .where(and(eq(pushSubscription.bookingId, b.id), isNull(pushSubscription.endedAt), ne(pushSubscription.endpoint, endpoint)))
  if (n >= PHONES_PER_BOOKING) throw createError({ statusCode: 409, statusMessage: `Reminders are on for ${PHONES_PER_BOOKING} phones already. Turn one off first.` })
  await db.insert(pushSubscription).values({ organizationId: b.organizationId, bookingId: b.id, endpoint, p256dh: keys.p256dh, auth: keys.auth })
    .onConflictDoUpdate({ target: [pushSubscription.bookingId, pushSubscription.endpoint], set: { p256dh: keys.p256dh, auth: keys.auth, endedAt: null, endedWhy: null } })
  return { on: true }
})
