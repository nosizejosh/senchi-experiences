import { z } from 'zod'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { publishTrail } from '../../../../../utils/trailData'

const body = z.object({ on: z.boolean(), version: z.number().int().min(1), walked: z.boolean().optional() }).strict()

/** POST /api/host/:slug/trails/:id/publish — put the draft in front of guests, or take the trail down (#128, D306). The host only: a partner writes, never publishes */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Check the form' })
  return await publishTrail(org.id, getRouterParam(event, 'id') ?? '', parsed.data, { userId: user.id, org: org.slug! })
})
