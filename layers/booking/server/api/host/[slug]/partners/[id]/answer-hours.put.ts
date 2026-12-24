import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { PARTNER_ANSWER_RULES, PARTNER_HOURS_MAX, PARTNER_HOURS_MIN, partnerHoursMax } from '../../../../../../shared/utils/partnerAnswerRules'
import { savePartnerHours } from '../../../../../utils/partnerHours'
import { requireTwoStep } from '../../../../../utils/twoStep'

const hours = z.number().int().min(PARTNER_HOURS_MIN).max(PARTNER_HOURS_MAX).nullable()
const body = z.object({ hours, was: z.number().int().nullable(), reason: z.string().trim().min(3).max(300) })

/**
 * PUT /api/host/:slug/partners/:id/answer-hours — one partner's own time to
 * answer an ask, or null for the host's window (#677, D280). It replaces a
 * host rule for that partner, so it is changed as one (D271): the host's
 * owner (or a sys-admin) with two-step sign-in, a reason and the value read
 * (`was`, 409). Forward only: asks already made keep their deadline.
 */
export default defineEventHandler(async (event) => {
  const { org, user, role } = await requireHostAccess(event)
  if (!isSystemAdmin(user.role) && role !== 'owner') throw createError({ statusCode: 403, statusMessage: 'Only the owner can change a partner\'s time to answer' })
  await requireTwoStep(user.id, 'change a partner\'s time to answer')
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) {
    const onHours = b.error.issues.some(i => i.path[0] === 'hours')
    throw createError(onHours
      ? { statusCode: 422, statusMessage: `Time to answer: a whole number from ${PARTNER_HOURS_MIN} to ${PARTNER_HOURS_MAX} hours, or none for your own window.` }
      : { statusCode: 400, statusMessage: 'Send the hours, the hours you read and a reason (3 to 300 characters)' })
  }
  const most = partnerHoursMax(await rulesNow(PARTNER_ANSWER_RULES, org.id))
  if (b.data.hours != null && b.data.hours > most) throw createError({ statusCode: 422, statusMessage: `Time to answer must fit between the opening and closing hours: at most ${most} hours.` })
  await savePartnerHours(org.id, routeId(event), b.data.hours, { was: b.data.was, reason: b.data.reason, userId: user.id })
  return { ok: true, hours: b.data.hours }
})
