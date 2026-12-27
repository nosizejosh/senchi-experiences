import { z } from '../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { changeProspect } from '../../../../../utils/prospects'
import { requireScout } from '../../../../../utils/scoutAccess'

/** PATCH /api/scout/:slug/prospects/:id — changes one of their own (#1102, D442). 409 `changed` with what it is `now` when `version` is an older copy */
const body = z.object({
  version: z.number().int().min(1), name: z.string().max(400).optional(), category: z.string().max(40).optional(), lat: z.number().optional(), lng: z.number().optional(),
  contactName: z.string().max(400).nullish(), contactPhone: z.string().max(60).nullish(), note: z.string().max(5000).nullish()
}).strict()
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  const id = routeId(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Check it and try again.' })
  return await changeProspect({ orgId: org.id, userId: user.id }, id, input.data)
})
