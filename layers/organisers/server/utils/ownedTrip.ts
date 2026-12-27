import type { H3Event } from 'h3'
import { allowRequest } from '~~/server/utils/rateLimit'
import { GROUP_CODE } from '../../../groups/shared/utils/groupPlan'
import { loadGroup, memberOf, notFound } from '../../../groups/server/utils/groupData'
import { requireLiveOrganiser } from './organiserData'
import { ownsTrip } from './openTrips'

/** The trip in the address, for the live organiser who runs it; 404 for a trip that isn't theirs, as for one that isn't there */
export async function ownedTrip(event: H3Event) {
  const { user, org } = await requireLiveOrganiser(event)
  setHeader(event, 'cache-control', 'private, no-store')
  if (!allowRequest(`organiser-trip:${user.id}`, 120, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Slow down a little and try again.' })
  const code = String(getRouterParam(event, 'code') ?? '')
  if (!GROUP_CODE.test(code)) throw notFound()
  const g = await loadGroup(code)
  const me = await memberOf(event, g.id)
  if (!me || !ownsTrip(g, org, me)) throw notFound()
  return { g, org, user, me }
}
