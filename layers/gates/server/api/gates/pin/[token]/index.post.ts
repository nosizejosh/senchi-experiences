import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { askUsed, openAsk } from '../../../../utils/gateAsk'
import { readGateInput } from '../../../../utils/gateInput'
import { saveGate } from '../../../../utils/gates'
import { pinPage } from '../../../../utils/pinPage'

/** POST /api/gates/pin/:token — pins the one gate the link is for (#1307, D484). The link is checked before the photo is read. 10 a minute per address */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`gate-pin-save:${clientIp(event)}`, 10, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many tries. Please wait a minute.' })
  setHeader(event, 'cache-control', 'private, no-store')
  const ask = await openAsk(getRouterParam(event, 'token') ?? '')
  if (!ask) throw createError({ statusCode: 410, statusMessage: 'This link has stopped working' })
  await saveGate(ask.of, await readGateInput(event), { as: 'partner', userId: null, ask: ask.id })
  await askUsed(ask.id)
  return await pinPage(ask.of, { business: ask.business, place: ask.place, town: ask.town })
})
