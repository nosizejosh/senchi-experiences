import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { bookingByLink } from '../../../../../../../booking/server/utils/bookingByLink'
import { chatView } from '../../../../../utils/aroundChat'

/**
 * GET /api/bookings/:code/around/chats/:chat?token=… — one chat after a yes
 * (#982, D409), with the booking's signed token: 404 for a wrong link and for
 * a chat this booking isn't one side of, alike. Reading marks nothing. 240 a
 * minute per address: an open chat looks every few seconds.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`around-chat:${clientIp(event)}`, 240, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  setHeader(event, 'cache-control', 'no-store')
  const id = await bookingByLink(event, getQuery(event).token)
  const chat = getRouterParam(event, 'chat') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(chat)) throw createError({ statusCode: 404, statusMessage: 'Chat not found' })
  return await chatView(id, chat)
})
