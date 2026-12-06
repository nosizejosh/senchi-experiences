import { z } from 'zod'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { usePayoutService } from '../../../utils/payouts'
import { requireMoneyAdmin } from '../../../utils/requireSysAdmin'

/**
 * POST /api/payments/payouts/finalize — admin only (D25).
 * Approves a payout Paystack is holding for an OTP. The code is sent by
 * Paystack to the business owner's phone; it is never logged or stored.
 * The final result still arrives on the webhook (transfer.success/failed).
 */
const bodySchema = z.object({
  transferCode: z.string().regex(/^TRF_[A-Za-z0-9]+$/, 'Not a Paystack transfer code'),
  otp: z.string().regex(/^\d{4,8}$/, 'The code is 4 to 8 digits'),
  country: z.string().length(2).default('GH')
})

export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const body = await readValidatedBody(event, bodySchema.parse)
  const payouts = usePayoutService()
  const result = await payouts.finalizeOtp(body.country.toUpperCase(), body.transferCode, body.otp)

  await logAuditEvent({
    userId: user.id,
    category: 'payment',
    action: 'payout_otp_finalize',
    targetType: 'payout',
    targetId: body.transferCode,
    status: result.success ? 'success' : 'failure',
    details: JSON.stringify({ status: result.status, error: result.error })
  })

  if (!result.success) {
    throw createError({ statusCode: result.status === 'disabled' ? 409 : 400, statusMessage: 'OTP not accepted', message: result.error || 'OTP not accepted' })
  }
  return { transferCode: body.transferCode, status: result.status }
})
