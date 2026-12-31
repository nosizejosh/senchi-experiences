import { z } from 'zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requirePayoutAccess } from '../../../../../utils/payoutAccess'
import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { approvePayout, PayoutError } from '../../../../../utils/payoutList'

const body = z.union([
  z.object({ otp: z.string().regex(/^\d{4,8}$/) }),
  z.object({ resend: z.literal(true) })
])

/**
 * POST /api/host/:slug/payouts/:id/otp — approves a pay-now transfer with the
 * code Paystack texts the business owner, or asks for a new code (D25, #46).
 * A sys-admin with two-step sign-in. The code is never logged or stored.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const access = await requirePayoutAccess(event, { write: true })
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'The code is 4 to 8 digits' })
  try {
    return await approvePayout(access.org.id, id, { ...('otp' in b.data ? { otp: b.data.otp } : { resend: true }), by: user.id })
  }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
