import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { guestGateByToken } from '../../../utils/guestGate'

/** GET /api/gates/private/:token — a guest's own gate, for whoever drives them (#1307, D484): public with its signed link, until some hours after the trip's day. Stopped, wrong and never made are the same 410. 60 a minute per address */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`gate-private:${clientIp(event)}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  setHeader(event, 'cache-control', 'private, no-store')
  const found = await guestGateByToken(getRouterParam(event, 'token') ?? '')
  if (!found) throw createError({ statusCode: 410, statusMessage: 'This link has stopped working' })
  return found
})
