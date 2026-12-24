import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * The trip card's link (#287, D66): `/t/<code>.<signature>`. Anyone in the
 * group can open it; it shows the day and where to meet, never names,
 * contact details, amounts or payment state, and it can't pay or change
 * anything. Signed for its own purpose, so it can never stand in for the
 * booking's own link (bookingToken), and the other way round. Nothing is
 * stored; it stops working System → Guests and data's days after the trip (60 by default, checked on reading).
 */
function key(): Buffer {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Bookings are not configured' })
  return createHmac('sha256', secret).update('senchi-trip-card-v1').digest()
}

const sign = (bookingId: string) => createHmac('sha256', key()).update(`trip:${bookingId}`).digest('base64url').slice(0, 22)

export const tripToken = (code: string, bookingId: string) => `${code}.${sign(bookingId)}`

/** The booking code a trip token names, before its signature is checked */
export function tripCode(token: string): string | null {
  const m = /^([A-Z]{2,6}-[A-HJ-NP-Z2-9]{6})\.([\w-]{22})$/.exec(token)
  return m ? m[1]! : null
}

export function checkTripToken(token: string, bookingId: string): boolean {
  const sig = token.split('.')[1] ?? ''
  const want = Buffer.from(sign(bookingId))
  const got = Buffer.from(sig)
  return want.length === got.length && timingSafeEqual(want, got)
}
