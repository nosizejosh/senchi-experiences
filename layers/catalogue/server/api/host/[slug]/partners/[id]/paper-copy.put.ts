import { z } from '../../../../../../../shared/app/utils/zod'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireTwoStep } from '../../../../../../../booking/server/utils/twoStep'
import { PAPER_COPY_OWN } from '../../../../../../shared/utils/paperCopyRules'
import { savePaperCopy } from '../../../../../utils/paperCopy'

const own = z.enum(PAPER_COPY_OWN).nullable()
const body = z.strictObject({ own, was: own, reason: z.string().trim().min(3).max(300) })

/**
 * PUT /api/host/:slug/partners/:id/paper-copy — whether this one partner's
 * paper agreement needs a photo or scan, or null for its kind's answer
 * (#1436, D538). 82Brands' to say, not the host's: a sys-admin with two-step
 * sign-in, a reason and the value read (`was`, 409).
 */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event)
  if (!isSystemAdmin((user as { role?: string | null }).role)) throw createError({ statusCode: 403, statusMessage: 'Only 82Brands can change whether a copy is needed' })
  await requireTwoStep(user.id, 'change whether a copy of the agreement is needed')
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send what it needs, what you read and a reason (3 to 300 characters)' })
  await savePaperCopy(org.id, routeId(event), b.data.own, { was: b.data.was, reason: b.data.reason, userId: user.id })
  return { ok: true }
})
