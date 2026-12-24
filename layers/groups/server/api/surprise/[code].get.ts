import { eq } from 'drizzle-orm'
import { groupPlan } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { GROUP_CODE } from '../../../shared/utils/groupPlan'
import { surpriseFor } from '../../utils/groupData'

/**
 * GET /api/surprise/:code — public with the guest of honour's own code
 * (#134, D180). What their link shows now: the organisers' teaser, the date
 * and pick-up time if allowed, and from the first day every stop either
 * opened (what, when, where) or sealed (when it opens and its clue). Never
 * the group's link, names, prices or anything sealed. The server decides
 * what is open each time, so the phone never holds a sealed stop. 404 once
 * the organisers turn the surprise off, or 60 days (by default) after the trip. Not
 * indexed; nothing cached. 120 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`surprise-read:${clientIp(event)}`, 120, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '')
  const gone = () => createError({ statusCode: 404, statusMessage: 'Nothing here any more' })
  if (!GROUP_CODE.test(code)) throw gone()
  const [g] = await getAdminDB().select().from(groupPlan).where(eq(groupPlan.surpriseCode, code)).limit(1)
  const view = g ? await surpriseFor(g) : null
  if (!view) throw gone()
  setHeader(event, 'cache-control', 'no-store')
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  return view
})
