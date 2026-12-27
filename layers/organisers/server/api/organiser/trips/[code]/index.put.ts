import { z } from '../../../../../../shared/app/utils/zod'
import { loadGroup } from '../../../../../../groups/server/utils/groupData'
import { ownedTrip } from '../../../../utils/ownedTrip'
import { setTrip, tripSettings } from '../../../../utils/openTrips'

const body = z.object({ open: z.boolean(), places: z.number().int().min(1).max(200), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), listed: z.boolean() })

/**
 * PUT /api/organiser/trips/:code — opens a shared plan for people to join,
 * changes its places, last day or whether their page lists it, or closes it
 * (#892, D416). The live organiser who runs it, with the
 * plan's own key of the member who opened it. Audited.
 */
export default defineEventHandler(async (event) => {
  const { g, org, user, me } = await ownedTrip(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the places and the last day to join.' })
  await setTrip(g, org, me, user.id, parsed.data)
  return await tripSettings(await loadGroup(g.code))
})
