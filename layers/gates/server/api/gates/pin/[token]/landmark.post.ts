import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { openAsk } from '../../../../utils/gateAsk'
import { readLandmarkPin } from '../../../../utils/gateInput'
import { pinLandmark } from '../../../../utils/pinPage'

/** POST /api/gates/pin/:token/landmark — the landmark's own pin, when they next pass it: "just after" becomes "80 m after" */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`gate-pin-save:${clientIp(event)}`, 10, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many tries. Please wait a minute.' })
  setHeader(event, 'cache-control', 'private, no-store')
  const ask = await openAsk(getRouterParam(event, 'token') ?? '')
  if (!ask) throw createError({ statusCode: 410, statusMessage: 'This link has stopped working' })
  await pinLandmark(ask.of, await readLandmarkPin(event), { as: 'partner', userId: null, ask: ask.id })
  return await pinPage(ask.of, { business: ask.business, place: ask.place, town: ask.town })
})
