import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../catalogue/server/utils/hostCatalogue'
import { askReplyAgain, markReplySent } from '../../../utils/reviewReplyWork'
import { BookingError } from '../../../utils/submitBooking'

const body = z.object({ action: z.enum(['sent', 'ask']) })

/**
 * POST /api/admin/review-replies/:id (#1098, D492). `sent`: this person sent
 * an approved reply, which stops R29's clock. `ask`: a declined one waits for
 * a yes again. Neither sends anything, so no two-step sign-in. Sys-admins
 */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say what happened: sent, or ask again.' })
  try { return b.data.action === 'sent' ? await markReplySent(id, me.id) : await askReplyAgain(id, me.id) }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message })
    throw e
  }
})
