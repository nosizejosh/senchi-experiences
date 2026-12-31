import { z } from '../../../../../../shared/app/utils/zod'
import { addProspect } from '../../../../utils/prospects'
import { STARTER_ID } from '../../../../../shared/utils/starter'
import { requireScout } from '../../../../utils/scoutAccess'

/** POST /api/scout/:slug/prospects — adds a prospect (#1102, D442). `id` is the phone's own, so one sent twice is one prospect; `starter` is the starter place it was, settled with it (#1306). 409 with `reason`: duplicate, outside, area_closed */
const body = z.object({
  id: z.uuid(), name: z.string().max(400), category: z.string().max(40), lat: z.number(), lng: z.number(),
  contactName: z.string().max(400).nullish(), contactPhone: z.string().max(60).nullish(), note: z.string().max(5000).nullish(), foundAt: z.string().max(40).optional(), starter: z.string().regex(STARTER_ID).nullish()
})
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'create')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Check it and try again.' })
  return await addProspect({ orgId: org.id, userId: user.id }, input.data)
})
