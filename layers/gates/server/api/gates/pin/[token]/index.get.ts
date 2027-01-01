import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { openAsk } from '../../../../utils/gateAsk'
import { pinPage } from '../../../../utils/pinPage'

/** GET /api/gates/pin/:token — what whoever was asked to pin a gate needs to do it (#1307, D484): the business, the gate it has now and how sure to be. Public with the link we sent; 410 once it has stopped, or for any other. 60 a minute per address */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`gate-pin:${clientIp(event)}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  setHeader(event, 'cache-control', 'private, no-store')
  const ask = await openAsk(getRouterParam(event, 'token') ?? '')
  if (!ask) throw createError({ statusCode: 410, statusMessage: 'This link has stopped working' })
  return await pinPage(ask.of, { business: ask.business, place: ask.place, town: ask.town })
})
