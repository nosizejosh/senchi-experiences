import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { countClip } from '../../../utils/huntData'
import { huntReader } from '../../../utils/huntReader'

/**
 * POST /api/hunts/:code/clip — somebody in the hunt shared a clip (#1337,
 * D526): one more on the hunt's count, and nothing else. It takes no body: no
 * clip, no name, no time. The key only shows that they are in this hunt; it
 * is not written down or logged. Answers 204. 20 an hour for each of them.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`hunt-clip-ip:${clientIp(event)}`, 120, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const r = await huntReader(event)
  if (!r.me) throw createError({ statusCode: 401, statusMessage: 'Take your place from your booking\'s link first.' })
  if (!allowRequest(`hunt-clip:${r.me.id}`, 20, 3_600_000)) throw createError({ statusCode: 429, statusMessage: 'That is plenty of clips for an hour.' })
  await countClip(r.hunt)
  setResponseStatus(event, 204)
  return null
})
