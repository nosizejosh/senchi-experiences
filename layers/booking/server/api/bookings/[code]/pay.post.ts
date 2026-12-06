import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../shared/utils/holds'
import { checkBookingToken } from '../../../utils/bookingLink'
import { BookingError } from '../../../utils/submitBooking'
import { startCheckout } from '../../../utils/startCheckout'
import { isSafeReturn } from '../../../../shared/utils/payments'
import { paystackError } from '../../../../../payments/server/utils/paystackError'

const body = z.object({
  token: z.string().min(10).max(200),
  /** Which payer (1 = the organiser; others come with split payment, #98) */
  payer: z.number().int().min(1).max(200).default(1),
  /** A path on this site to come back to after paying */
  returnTo: z.string().max(300).optional()
})

/**
 * POST /api/bookings/:code/pay — public with the booking's signed token
 * (TRD T4), guest checkout (#36). Replaces D23's admin-only initialize for
 * guests: the amount comes from the booking (deposit, or full, then the
 * balance), never from the request. Answers { reference, authorizationUrl,
 * amountPesewas, purpose, reused }; the guest goes to Paystack's page. A
 * second tap within 30 minutes gets the same checkout. 409 when the hold
 * ran out or there is nothing to pay. Wrong code or token: 404.
 * Rate-limited per address. Nothing here marks anything paid.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-pay:${clientIp(event)}`, 20, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code) || !parsed.success) throw notFound()
  const [b] = await getAdminDB().select({ id: booking.id, onDate: booking.onDate }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, parsed.data.token)) throw notFound()

  const returnTo = parsed.data.returnTo && isSafeReturn(parsed.data.returnTo)
    ? parsed.data.returnTo
    : `/booking/${code}?token=${encodeURIComponent(parsed.data.token)}`
  const base = String(useRuntimeConfig().public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  try {
    setHeader(event, 'cache-control', 'no-store')
    return await startCheckout(code, { payer: parsed.data.payer, callbackUrl: `${base}${returnTo}` })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    return paystackError(err)
  }
})
