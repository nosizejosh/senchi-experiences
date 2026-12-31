import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { signView } from '../../../utils/agreementSign'

/** GET /api/agreement/:token — public by design (#1105, D505): the agreement a scout opened for one partner, while it can be signed. After that only that it was signed, or ended. Never a whole phone number or a name somebody typed. 60 a minute per address */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`agreement:${clientIp(event)}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  return await signView(String(getRouterParam(event, 'token') ?? ''))
})
