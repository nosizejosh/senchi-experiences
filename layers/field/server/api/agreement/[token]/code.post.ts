import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { sendSignCode } from '../../../utils/agreementSign'

/** POST /api/agreement/:token/code — texts a code to the partner's own number (#1105, D505). Takes nothing from the request: the number is the one the agreement was made with. One a minute, and so many a link, counted in the database; 10 an hour per address */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`agreement-code:${clientIp(event)}`, 10, 3_600_000)) throw createError({ statusCode: 429, statusMessage: 'Too many codes from here. Please try again in an hour.' })
  setHeader(event, 'cache-control', 'private, no-store')
  return await sendSignCode(String(getRouterParam(event, 'token') ?? ''))
})
