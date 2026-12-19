import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { loadGroup, memberOf } from '../../../../../groups/server/utils/groupData'
import { MEMORY_KEY_HEADER, albumState } from '../../../../shared/utils/memories'
import { albumGroup, issueKey, albumNotFound, albumNoKey, onTheTrip, requireAlbum, setAlbumCookies, albumToday } from '../../../utils/memoryData'

/**
 * POST /api/memories/:code/key — the album key for this phone (#133, D210,
 * D241). With the member's group token (`x-group-member`, D160): issues a
 * new album key (the same album member, this phone's own key) and
 * answers { key, keptUntil }; the page keeps the key on the phone. Each
 * phone gets its own key (D243); a member who joined after the trip's last
 * day gets none (404, as a stranger). With an
 * album key in `x-memory-key`: sets the album's cookies again (they were
 * cleared, or this is the installed app) and answers { keptUntil }.
 * Both set the HttpOnly cookies the page, photos and clips are read with.
 * No token: 401. Not a member, or no such plan: 404. Before the trip's first
 * day: 409 with the day it opens. 30 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`memories-key:${clientIp(event)}`, 30, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  setHeader(event, 'cache-control', 'private, no-store')
  const code = String(getRouterParam(event, 'code') ?? '')
  if (getRequestHeader(event, MEMORY_KEY_HEADER)) {
    const a = await requireAlbum(event, { write: true })
    setAlbumCookies(event, code, String(getRequestHeader(event, MEMORY_KEY_HEADER)), a.state.keptUntil)
    return { keptUntil: a.state.keptUntil }
  }
  // A new key needs the group: within D160's 60 days, as a member who hasn't left
  const known = await albumGroup(code)
  if (!known) throw albumNotFound()
  const g = await loadGroup(code)
  const gm = await memberOf(event, g.id)
  if (!gm) throw albumNoKey()
  const state = albumState(g.onDate, g.endsOn, albumToday())
  if (state.state === 'ended') throw albumNotFound()
  // Only people on the trip (D208, D243): someone who joined from the link after its last day gets nothing, as a stranger
  if (!onTheTrip(gm, g.endsOn)) throw albumNotFound()
  if (state.state === 'before') throw createError({ statusCode: 409, statusMessage: `Memories opens on the trip's first day, ${g.onDate}.`, data: { opensOn: g.onDate } })
  const { key } = await issueKey(g.id, gm)
  setAlbumCookies(event, code, key, state.keptUntil)
  return { key, keptUntil: state.keptUntil }
})
