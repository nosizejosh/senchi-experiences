import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { z } from '../../../../../../../shared/app/utils/zod'
import { bookingByLink } from '../../../../../../../booking/server/utils/bookingByLink'
import { chatAct, chatView } from '../../../../../utils/aroundChat'

const act = z.discriminatedUnion('do', [
  z.object({ do: z.literal('say'), id: z.string().uuid(), text: z.string().max(2000) }).strict(),
  z.object({ do: z.literal('read') }).strict(),
  z.object({ do: z.literal('block') }).strict(),
  z.object({ do: z.literal('report'), reason: z.string().max(40), message: z.string().uuid().nullable() }).strict()
])

/**
 * POST /api/bookings/:code/around/chats/:chat — { token, act } (#982, D409):
 * say something, mark it read, block, or report (which blocks too). Answers
 * with the chat as it now is. 30 a minute per booking for what is said;
 * blocking and reporting are never held up by it.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`around-chat-ip:${clientIp(event)}`, 240, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const raw = await readBody<{ token?: unknown, act?: unknown }>(event).catch(() => null)
  const id = await bookingByLink(event, raw?.token)
  const chat = getRouterParam(event, 'chat') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(chat)) throw createError({ statusCode: 404, statusMessage: 'Chat not found' })
  const parsed = act.safeParse(raw?.act)
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'I didn\'t understand that.' })
  if (parsed.data.do === 'say' && !allowRequest(`around-say:${id}`, 30, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Slow down a little and try again.' })
  setHeader(event, 'cache-control', 'no-store')
  await chatAct(id, chat, parsed.data)
  return await chatView(id, chat)
})
