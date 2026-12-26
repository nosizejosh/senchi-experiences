import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { GROUP_CODE } from '../../../../../groups/shared/utils/groupPlan'
import { loadGroup, memberOf } from '../../../../../groups/server/utils/groupData'
import { huntView } from '../../../utils/huntData'
import { huntOf, stateOf } from '../../../utils/huntPeople'

/**
 * GET /api/hunts/:code — the hunt of the shared plan with this code, for its
 * members only (their token in `x-group-member`; 401 without one). Never a
 * word on a card, a coordinate, or a treasure's name before it is found.
 * `?since=<version>&state=<state>` answers { same: true } when neither has
 * moved: a hunt starts and ends by the clock, with no change to count. 240 a
 * minute per address. Not cached, not indexed.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`hunt-read:${clientIp(event)}`, 240, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const code = String(getRouterParam(event, 'code') ?? '')
  const none = () => createError({ statusCode: 404, statusMessage: 'There is no hunt here.' })
  setHeader(event, 'cache-control', 'no-store')
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  if (!GROUP_CODE.test(code)) throw none()
  const g = await loadGroup(code)
  const me = await memberOf(event, g.id)
  if (!me) throw createError({ statusCode: 401, statusMessage: 'Join the plan first.' })
  const h = await huntOf(g.id)
  if (!h) throw none()
  const q = getQuery(event)
  if (Number(q.since) === h.version && q.state === stateOf(h)) return { same: true as const, now: new Date().toISOString() }
  return await huntView(h, me)
})
