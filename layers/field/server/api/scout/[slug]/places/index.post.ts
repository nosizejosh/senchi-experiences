import { z } from '../../../../../../shared/app/utils/zod'
import { STARTER_ID } from '../../../../../shared/utils/starter'
import { requireScout } from '../../../../utils/scoutAccess'
import { provePlace } from '../../../../utils/starter'

/** POST /api/scout/:slug/places — a scout proved a place (#1306, D482): ours is made, and `starter`, the starter place it was, is settled. `id` is the phone's own, so one sent twice is one. 409 with `reason`: have_it, outside, area_closed */
const body = z.object({ id: z.uuid(), starter: z.string().regex(STARTER_ID).nullish(), use: z.string().max(20), name: z.string().max(400), lat: z.number(), lng: z.number(), provedAt: z.string().max(40).optional() })
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'create')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Check it and try again.' })
  return await provePlace({ orgId: org.id, userId: user.id }, input.data)
})
