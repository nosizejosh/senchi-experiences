import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { entryView } from '../../../utils/huntEntry'
import { huntView } from '../../../utils/huntData'
import { huntReader } from '../../../utils/huntReader'
import { stateOf } from '../../../utils/huntPeople'

/**
 * GET /api/hunts/:code — the hunt of the shared plan with this code, for its
 * members only, or of a booking's tickets by its own link (#1336), for whoever
 * took a place on it: their token in `x-group-member`. Without one a plan's
 * code is a 401, and a booking's link answers `{ entry, … }`: the day, how
 * many tickets, and the first names already in. Never a word on a card, a
 * coordinate, or a treasure's name before it is found.
 * `?since=<version>&state=<state>` answers { same: true } when neither has
 * moved: a hunt starts and ends by the clock, with no change to count. 240 a
 * minute per address. Not cached, not indexed.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`hunt-read:${clientIp(event)}`, 240, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const r = await huntReader(event)
  if (!r.me) return await entryView(r.entry)
  const h = r.hunt
  const q = getQuery(event)
  if (Number(q.since) === h.version && q.state === stateOf(h)) return { same: true as const, now: new Date().toISOString() }
  return await huntView(h, r.me)
})
