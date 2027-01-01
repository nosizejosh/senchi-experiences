import type { H3Event } from 'h3'
import { GROUP_CODE } from '../../../groups/shared/utils/groupPlan'
import { loadGroup, memberOf } from '../../../groups/server/utils/groupData'
import { HUNT_ENTRY } from '../../shared/utils/huntSeats'
import { playerOf, readEntry, type Entry, type HuntPerson } from './huntEntry'
import { huntOf, stateOf, type HuntRow } from './huntPeople'

/**
 * Who is asking, for which hunt, behind `/api/hunts/:code`: a shared plan's
 * code and a member's key (#934), or a booking's own link and the key its
 * ticket holder was given (#1336). `me` null with an `entry`: this phone has
 * no place yet.
 */
const none = () => createError({ statusCode: 404, statusMessage: 'There is no hunt here.' })

export async function huntReader(event: H3Event): Promise<{ hunt: HuntRow, me: HuntPerson } | { entry: Entry, me: null }> {
  const code = String(getRouterParam(event, 'code') ?? '')
  setHeader(event, 'cache-control', 'no-store')
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  if (HUNT_ENTRY.test(code)) {
    const entry = await readEntry(code)
    if (!entry) throw none()
    const me = await playerOf(event, entry)
    // Cancelled before the start, its places go; once it is on, nobody is taken out
    return me && entry.hunt && (entry.tickets || stateOf(entry.hunt) !== 'soon') ? { hunt: entry.hunt, me } : { entry, me: null }
  }
  if (!GROUP_CODE.test(code)) throw none()
  const g = await loadGroup(code)
  const m = await memberOf(event, g.id)
  if (!m) throw createError({ statusCode: 401, statusMessage: 'Join the plan first.' })
  const h = await huntOf(g.id)
  if (!h) throw none()
  return { hunt: h, me: { id: m.id, firstName: m.firstName, organiser: m.role === 'organiser', bookingId: null } }
}
