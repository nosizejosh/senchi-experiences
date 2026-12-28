import { z } from '../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isVisitOutcome, PROSPECT_LIMITS } from '../../../../../../shared/utils/scouts'
import { logVisit } from '../../../../../utils/prospects'
import { requireScout } from '../../../../../utils/scoutAccess'

/** POST /api/scout/:slug/prospects/:id/visits — logs a visit to one of their own, once for each `id` the phone makes (#1102, D442) */
const body = z.object({ id: z.uuid(), outcome: z.string().refine(isVisitOutcome), note: z.string().max(PROSPECT_LIMITS.note).nullish(), visitedAt: z.string().max(40).optional() }).strict()
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  const id = routeId(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Say what came of the visit.' })
  return await logVisit({ orgId: org.id, userId: user.id }, id, { ...input.data, outcome: input.data.outcome as Parameters<typeof logVisit>[2]['outcome'] })
})
