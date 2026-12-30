import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { GROUP_CODE } from '../../../../shared/utils/groupPlan'
import { loadGroup, notFound } from '../../../utils/groupData'
import { askOf, takeBackAsk } from '../../../utils/groupAsks'

/**
 * DELETE /api/groups/:code/ask — someone takes back their own request to join
 * (#1130, D428), with the key of the phone that asked in `x-group-member`:
 * 401 without it. Nothing of the request is kept. 409 once it is answered.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`group-ask-back:${clientIp(event)}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const code = String(getRouterParam(event, 'code') ?? '')
  if (!GROUP_CODE.test(code)) throw notFound()
  const g = await loadGroup(code)
  const mine = await askOf(event, g.id)
  if (!mine) throw createError({ statusCode: 401, statusMessage: 'I can\'t find a request from this phone.' })
  await takeBackAsk(mine)
  setHeader(event, 'cache-control', 'no-store')
  return { ok: true }
})
