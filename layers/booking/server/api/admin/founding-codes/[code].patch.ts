import { z } from 'zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { setFounding } from '../../../utils/founding'
import { BookingError } from '../../../utils/submitBooking'
import { normaliseCode } from '../../../../../catalogue/shared/utils/promo'

const body = z.object({ active: z.boolean(), reason: z.string().trim().min(3).max(300) })

/** PATCH /api/admin/founding-codes/:code — turns one invitation off or on (#65, D315). A sys-admin with two-step sign-in and a reason */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say on or off, and why' })
  try {
    await setFounding(normaliseCode(getRouterParam(event, 'code')), b.data.active, { userId: user.id, reason: b.data.reason })
    return { ok: true }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
