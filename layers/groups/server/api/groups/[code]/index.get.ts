import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { GROUP_CODE } from '../../../../shared/utils/groupPlan'
import { groupView, loadGroup, memberOf, notFound } from '../../../utils/groupData'

/**
 * GET /api/groups/:code — public with the link's code (#99, D160). The
 * shared plan as the group sees it: the occasion, the day's stops at their
 * times with prices from the quote engine, first names (never phones), the
 * questions with who voted for what, comments and open suggestions. With the
 * member's token in `x-group-member` it also says who "me" is and my votes.
 * `?since=<version>` answers { same: true } when nothing has changed, so an
 * open page can look every 15 seconds cheaply. 240 a minute per address.
 * Not indexed; nothing cached.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`group-read:${clientIp(event)}`, 240, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '')
  if (!GROUP_CODE.test(code)) throw notFound()
  const g = await loadGroup(code)
  setHeader(event, 'cache-control', 'no-store')
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  const since = Number(getQuery(event).since)
  if (Number.isInteger(since) && since === g.version) return { same: true, version: g.version }
  return await groupView(g, await memberOf(event, g.id))
})
