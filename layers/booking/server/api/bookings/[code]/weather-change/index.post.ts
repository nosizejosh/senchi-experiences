import { eq } from 'drizzle-orm'
import { z } from '../../../../../../shared/app/utils/zod'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../../shared/utils/holds'
import { checkBookingToken } from '../../../../utils/bookingLink'
import { BookingError } from '../../../../utils/submitBooking'
import { askChange } from '../../../../utils/weatherChanges'

const body = z.object({
  token: z.string().min(10).max(200),
  product: z.string().regex(/^[a-z0-9-]{2,80}$/),
  /** The stop's day of the trip (0 = the first) */
  day: z.number().int().min(0).max(60).default(0),
  kind: z.enum(['next_day', 'swap']),
  /** The next day for these other stops of the last day too, in one change (#1008, D463): the ones offered, by product */
  together: z.array(z.string().regex(/^[a-z0-9-]{2,80}$/)).min(1).max(20).optional(),
  /** The indoor stop to swap to, one of those offered */
  swap: z.string().regex(/^[a-z0-9-]{2,80}$/).optional()
}).refine(b => (b.kind === 'swap') === !!b.swap, 'swap names the product, only for a swap')

/**
 * POST /api/bookings/:code/weather-change — public with the booking's signed
 * token (#590, D261). The guest asks for one of the choices: the next day (`together`: with the other
 * stops of the last day, #1008), or a swap. It is priced again by the server (never the request) and must still
 * be on offer; every supplier whose places change is asked. Nothing is held
 * or charged until they all say yes. Wrong code or token: 404; not open, or a
 * change already asked: 409. 20 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-change:${clientIp(event)}`, 20, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code)) throw notFound()
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say which stop, and the next day or which swap.' })
  const [b] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, parsed.data.token)) throw notFound()
  setHeader(event, 'cache-control', 'no-store')
  try {
    return await askChange(b.id, { product: parsed.data.product, day: parsed.data.day }, parsed.data.kind === 'swap' ? { kind: 'swap', product: parsed.data.swap! } : { kind: 'next_day', together: parsed.data.together })
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
