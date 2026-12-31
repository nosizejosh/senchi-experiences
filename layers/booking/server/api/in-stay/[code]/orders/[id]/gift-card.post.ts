import { z } from '../../../../../../../shared/app/utils/zod'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { getCodeSettings } from '../../../../../utils/codeSettings'
import { payOrderWithGiftCard } from '../../../../../utils/inStayOrders'
import { said, stayOfRequest } from '../../../../../utils/inStayRoute'

const body = z.object({ code: z.string().trim().min(10).max(40) }).strict()

/**
 * POST /api/in-stay/:code/orders/:id/gift-card — with a phone's pass (#724,
 * D337): pays for all of an order still waiting to be paid from a gift card.
 * The amount is the order's own. Tries share the booking page's limits (D170),
 * per address and per booking, so codes can't be guessed from a flat either.
 */
export default defineEventHandler(async (event) => {
  const { unit, stay } = await stayOfRequest(event, { key: 'gift', max: 20 })
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Order not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'A gift card code looks like SNX-7K2Q-M4PA-9XRT.' })
  const g = (await getCodeSettings()).settings.giftCards
  if (!allowRequest(`gift-try:${clientIp(event)}`, g.triesPerMinute, 60_000) || !allowRequest(`gift-try-day:${stay.b.code}`, g.triesPerDayPerBooking, 86_400_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many tries. Please wait a while and try again.' })
  }
  return await said(() => payOrderWithGiftCard(unit, stay, id, parsed.data.code))
})
