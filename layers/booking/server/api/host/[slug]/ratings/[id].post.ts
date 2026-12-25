import { z } from '../../../../../../shared/app/utils/zod'
import { requireHostAccess, routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireTwoStep } from '../../../../utils/twoStep'
import { leaveOut, readWords } from '../../../../utils/ratings'
import { BookingError } from '../../../../utils/submitBooking'

const wordsAt = z.iso.datetime()
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('show'), wordsAt }),
  z.object({ action: z.literal('private'), wordsAt, reason: z.enum(['names_someone', 'abusive', 'not_about_it']) }),
  z.object({ action: z.literal('leave_out'), reason: z.string().trim().min(10).max(300) }),
  z.object({ action: z.literal('count') })
])

/**
 * POST /api/host/:slug/ratings/:id (#742, D334). The host's owners and admins
 * read a guest's words: on the page, or kept off it with one of three
 * reasons, none of them a low rating. Leaving the stars out of the average is
 * for a sys-admin with two-step sign-in: a host can't drop a bad one.
 */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Pick a reason to keep the words off the page, or say in at least 10 letters why the rating is left out.' })
  const x = parsed.data
  try {
    if (x.action === 'show' || x.action === 'private') await readWords(org.id, id, { wordsAt: x.wordsAt, reason: x.action === 'private' ? x.reason : null }, user.id)
    else {
      if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Only 82Brands can leave a rating out, or count it again.' })
      await requireTwoStep(user.id, 'leave out a rating')
      await leaveOut(org.id, id, x.action === 'leave_out' ? x.reason : null, user.id)
    }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
  return { ok: true }
})
