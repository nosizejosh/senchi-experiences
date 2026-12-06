import { z } from 'zod'
import { requireSysAdmin } from '../../../utils/requireSysAdmin'
import { reconcileDay, yesterday } from '../../../../../booking/server/utils/reconcile'

const body = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })

/**
 * POST /api/payments/reconciliations — sys-admin only (#312). Runs the
 * daily check with Paystack for `day` (yesterday by default) now and
 * replaces that day's result. Today or a past day only. It can apply a
 * payment Paystack confirmed whose notice never arrived, as the notice
 * would have; it never refunds or moves money.
 */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const parsed = body.safeParse(await readBody(event).catch(() => ({})) ?? {})
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give a day as YYYY-MM-DD.' })
  const day = parsed.data.day ?? yesterday()
  const today = new Date().toISOString().slice(0, 10)
  if (day > today) throw createError({ statusCode: 400, statusMessage: 'That day hasn\'t happened yet.' })
  const r = await reconcileDay(day, 'admin')
  console.log(`[payments] daily check ${day} run by ${user.id}: ${r.status}`)
  return r
})
