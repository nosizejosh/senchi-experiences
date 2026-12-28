import { z } from '../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { changeProspect } from '../../../../../utils/prospects'
import { requireScout } from '../../../../../utils/scoutAccess'

/** PATCH /api/scout/:slug/prospects/:id — changes one of their own (#1102, D443). `was`: what the phone showed for each answer it changes; 409 `changed` with what it is `now` when that isn't so any more */
const answers = z.object({
  name: z.string().max(400), category: z.string().max(40), lat: z.number(), lng: z.number(),
  contactName: z.string().max(400).nullable(), contactPhone: z.string().max(60).nullable(), note: z.string().max(5000).nullable()
}).partial().strict()
const body = z.object({ change: answers, was: answers }).strict()
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  const id = routeId(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Check it and try again.' })
  return await changeProspect({ orgId: org.id, userId: user.id }, id, input.data.change, input.data.was)
})
