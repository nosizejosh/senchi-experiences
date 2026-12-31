import { z } from '../../../../../../../shared/app/utils/zod'
import { STARTER_ID } from '../../../../../../shared/utils/starter'
import { requireScout } from '../../../../../utils/scoutAccess'
import { starterGone } from '../../../../../utils/starter'

/** POST /api/scout/:slug/starter/:id/gone { why } — a starter place that isn't there, or that we have already (#1306, D482): it is settled, and what the open data said of it goes */
const body = z.object({ why: z.enum(['not_there', 'have_it']) }).strict()
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  const id = getRouterParam(event, 'id') ?? ''
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!STARTER_ID.test(id) || !input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Try again.' })
  return await starterGone({ orgId: org.id, userId: user.id }, id, input.data.why)
})
