import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { albumStamp, albumView, requireAlbum } from '../../../utils/memoryData'

/**
 * GET /api/memories/:code — the album, for its members only (#133, D208).
 * The album key in `x-memory-key` or the album's cookie (D241). No key: 401;
 * a key of another album, a code that doesn't exist, an album not open yet
 * or ended: 404, all alike. `?since=<stamp>` answers { same: true } when
 * nothing on the wall changed, so an open page can look every 15 seconds.
 * 240 a minute per address. Not indexed; nothing cached.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`memories-read:${clientIp(event)}`, 240, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const a = await requireAlbum(event)
  const since = String(getQuery(event).since ?? '')
  if (since) {
    const stamp = await albumStamp(a.group.id)
    if (since === stamp) return { same: true, stamp }
  }
  return await albumView(a)
})
