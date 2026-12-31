import { z } from '../../../../../../shared/app/utils/zod'
import { requireScout } from '../../../../utils/scoutAccess'
import { checkAgain } from '../../../../utils/starter'

/** PATCH /api/scout/:slug/places/:id — a scout stood at one of ours again (#1306, D481), in an area of theirs: what they saw is what it is now. An older look sent late changes nothing */
const body = z.object({ use: z.string().max(20), name: z.string().max(400), lat: z.number(), lng: z.number(), provedAt: z.string().max(40).optional() })
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  const id = z.uuid().safeParse(getRouterParam(event, 'id'))
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!id.success || !input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Check it and try again.' })
  return await checkAgain({ orgId: org.id, userId: user.id }, id.data, input.data)
})
