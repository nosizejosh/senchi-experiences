import { z } from '../../../../../shared/app/utils/zod'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { bookingByLink, guestRatings } from '../../../utils/bookingByLink'
import { rateTrip } from '../../../utils/ratings'
import { BookingError } from '../../../utils/submitBooking'

const body = z.object({
  token: z.string().max(200),
  ratings: z.array(z.object({
    product: z.string().regex(/^[a-z0-9-]{2,80}$/),
    stars: z.number().int().min(1).max(5),
    words: z.string().max(400).nullish()
  })).min(1).max(12).refine(a => new Set(a.map(x => x.product)).size === a.length)
})

/**
 * POST /api/bookings/:code/ratings — the guest rates the stops of a trip that
 * is over (#742, D334), with the booking's signed token: 1 to 5 stars each,
 * and a few words if they like. Sent again, it replaces what they gave.
 * Stars count with several others' (#1202); words wait for a person. 20 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-rate:${clientIp(event)}`, 20, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const raw = await readBody(event).catch(() => null)
  // The link first: a wrong one is 404 whatever else is sent
  const id = await bookingByLink(event, raw?.token)
  const parsed = body.safeParse(raw)
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give each stop 1 to 5 stars, and at most 400 letters.' })
  setHeader(event, 'cache-control', 'no-store')
  try {
    return guestRatings(await rateTrip(id, parsed.data.ratings))
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
