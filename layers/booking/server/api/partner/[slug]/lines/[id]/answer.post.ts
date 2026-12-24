import { z } from 'zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { PARTNER_REASONS } from '../../../../../../shared/utils/partnerPortal'
import { answerAsPartner, requirePartnerAccess } from '../../../../../utils/partnerPortal'
import { BookingError } from '../../../../../utils/submitBooking'

const body = z.discriminatedUnion('answer', [
  z.object({ answer: z.literal('accept') }),
  z.object({ answer: z.literal('decline'), reason: z.enum(Object.keys(PARTNER_REASONS) as [keyof typeof PARTNER_REASONS]), confirm: z.literal(true) })
])

/**
 * POST /api/partner/:slug/lines/:id/answer — the partner says yes or no to
 * one of their own asked stops (#64, D168). Owners and admins of the partner
 * only (members read; a sys-admin who isn't a member answers on the host's
 * route). { answer: 'accept' } confirms it; { answer: 'decline', reason,
 * confirm: true } cancels the guest's whole booking and refunds it in full
 * (D80), so it needs the reason and the confirm. No two-step sign-in here: no
 * answer by the deadline does the same on its own (D168). Another partner's
 * stop is 404; a stop already answered, or a booking not paid, is 409.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event, { answer: true })
  const lineId = routeId(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Answer accept, or decline with a reason and confirm: true.' })
  try {
    return await answerAsPartner(access.org.id, lineId, parsed.data, { userId: access.user.id })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
