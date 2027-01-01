import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { z } from '../../../../../shared/app/utils/zod'
import { bookingByLink } from '../../../../../booking/server/utils/bookingByLink'
import { askMoneyBack, huntCard } from '../../../utils/huntCard'

const body = z.object({ token: z.string().max(200) }).strict()

/**
 * POST /api/hunt-tickets/:code/back — "Get my money back", with the booking's
 * signed token, after its hunt moved and before it is counted again (#1336,
 * D517). It moves no money: it asks a person, who cancels the booking. Asked
 * twice, it is asked once. Too late, or nothing to give back: 409. 10 a minute
 * per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`hunt-back:${clientIp(event)}`, 10, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many tries. Please wait a minute.' })
  setHeader(event, 'cache-control', 'no-store')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  const id = await bookingByLink(event, parsed.success ? parsed.data.token : null)
  await askMoneyBack(id)
  return { card: await huntCard(id) }
})
