import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { requireTwoStep } from '../../../../../../booking/server/utils/twoStep'
import { pauseOrganiser } from '../../../../utils/organiserData'

const body = z.object({ paused: z.boolean(), reason: z.string().trim().min(10).max(500) })

/**
 * POST /api/admin/organisers/:id/pause — 82Brands pauses a tour organiser, or
 * opens them again (#892, D415): { paused, reason }. At once nobody new joins
 * their trips and their page closes; people already in keep their plan. A
 * sys-admin with two-step sign-in; audited, and the organiser is emailed the reason.
 */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  await requireTwoStep(me.id, 'pause an organiser')
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.string().uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say why, in at least 10 characters. They read it.' })
  return await pauseOrganiser(id, parsed.data.paused, parsed.data.reason, me.id)
})
