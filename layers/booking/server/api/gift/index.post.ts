import { z } from 'zod'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { startGiftPurchase } from '../../utils/giftCards'
import { BookingError } from '../../utils/submitBooking'
import { paystackError } from '../../../../payments/server/utils/paystackError'

const body = z.object({
  amountPesewas: z.number().int().positive(),
  recipientName: z.string().trim().min(1).max(60),
  note: z.string().trim().max(300).optional(),
  fromName: z.string().trim().min(1).max(60),
  /** Where the card goes: an email or a Ghana mobile */
  sendTo: z.string().trim().min(5).max(200)
})

/**
 * POST /api/gift — starts buying a gift card (#62, D170): the amount is
 * checked against the settings on the server, the card is made pending,
 * and the buyer goes to Paystack. Nothing is issued here: the code is made
 * only once Paystack's own record confirms the payment. Rate-limited.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`gift-buy:${clientIp(event)}`, 10, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Choose an amount, who it\'s for, who it\'s from and where to send it' })
  const base = String(useRuntimeConfig().public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  setHeader(event, 'cache-control', 'no-store')
  try {
    return await startGiftPurchase(b.data, { callbackBase: base })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    return paystackError(err)
  }
})
