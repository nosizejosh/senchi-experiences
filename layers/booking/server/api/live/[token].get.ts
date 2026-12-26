import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { familyView, isShareToken } from '../../utils/liveTrip'

/**
 * GET /api/live/:token — public by design (#132, D207): the family link the
 * guest chose to share. The sharer's first name, the stops with their times
 * and who runs them, and where the day is, from the taps. Never another
 * name, a phone number, an amount, a payment, the booking code, a map or a
 * location. `quiet` says only whether to be calm, not the occasion. A stopped
 * or ended link answers only `{ state, name, quiet }`. An
 * unknown token is 404. `?poll=1` (the page's own refresh) isn't counted as
 * an opening. 60 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`trip-live:${clientIp(event)}`, 60, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const token = String(getRouterParam(event, 'token') ?? '')
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Not found' })
  if (!isShareToken(token)) throw notFound()
  const view = await familyView(token, { count: getQuery(event).poll !== '1' })
  if (!view) throw notFound()
  setHeader(event, 'cache-control', 'no-store')
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  return view
})
