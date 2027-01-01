import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { bookingByLink } from '../../../../../booking/server/utils/bookingByLink'
import { z } from '../../../../../shared/app/utils/zod'
import { answerCar } from '../../../utils/rideCars'

const body = z.strictObject({ token: z.string().min(10).max(200), id: z.uuid(), yes: z.boolean() })

/**
 * POST /api/bookings/:code/ride-car — public with the booking's signed token
 * (#1123, D534): is a smaller car all right? { token, id, yes }. Another
 * booking's question is 404; one that has closed is 409 and the car they
 * booked stays. A yes moves no money: a person approves what goes back. 20 a
 * minute per address.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  if (!allowRequest(`ride-car:${clientIp(event)}`, 20, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say yes or no.' })
  return answerCar(await bookingByLink(event, b.data.token), b.data.id, b.data.yes)
})
