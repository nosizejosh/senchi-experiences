import { eq } from 'drizzle-orm'
import { z } from '../../../../../../shared/app/utils/zod'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../../shared/utils/holds'
import { isSafeReturn } from '../../../../../shared/utils/payments'
import { checkBookingToken } from '../../../../utils/bookingLink'
import { BookingError } from '../../../../utils/submitBooking'
import { startChangeCheckout } from '../../../../utils/weatherChanges'
import { paystackError } from '../../../../../../payments/server/utils/paystackError'

const body = z.object({
  token: z.string().min(10).max(200),
  change: z.string().uuid(),
  /** Paid in shares, each their part (#642, D288): the organiser pays every part still open, not only their own */
  rest: z.boolean().optional(),
  returnTo: z.string().max(300).optional()
})

/**
 * POST /api/bookings/:code/weather-change/pay — public with the booking's
 * signed token (#590, D261). Opens Paystack for the difference of a change
 * that everyone said yes to, while it's held: the amount is the change's, set
 * by the server on the last yes, never the request. Answers { reference,
 * authorizationUrl, amountPesewas, reused }; a second tap within 30 minutes
 * gets the same checkout. Nothing here marks anything paid or applies the
 * change: that waits for the server to verify the payment. Past the deadline:
 * 409. When each payer pays a part (#642, D288) it opens the organiser's own,
 * or with `rest` every part still open. Wrong code or token: 404. 20 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-change-pay:${clientIp(event)}`, 20, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code) || !parsed.success) throw notFound()
  const [b] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, parsed.data.token)) throw notFound()
  const returnTo = parsed.data.returnTo && isSafeReturn(parsed.data.returnTo) ? parsed.data.returnTo : `/booking/${code}?token=${encodeURIComponent(parsed.data.token)}`
  const base = String(useRuntimeConfig().public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  setHeader(event, 'cache-control', 'no-store')
  try {
    return await startChangeCheckout(code, parsed.data.change, `${base}${returnTo}`, { payer: 1, rest: parsed.data.rest })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    return paystackError(err)
  }
})
