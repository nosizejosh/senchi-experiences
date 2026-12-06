import { z } from 'zod'
import { usePayoutService } from '../../../utils/payouts'
import { requireMoneyAdmin } from '../../../utils/requireSysAdmin'

/** POST /api/payments/payouts/resend-otp — admin only (D25). Paystack texts a new code. */
const bodySchema = z.object({
  transferCode: z.string().regex(/^TRF_[A-Za-z0-9]+$/, 'Not a Paystack transfer code'),
  country: z.string().length(2).default('GH')
})

export default defineEventHandler(async (event) => {
  await requireMoneyAdmin(event)
  const body = await readValidatedBody(event, bodySchema.parse)
  const result = await usePayoutService().resendOtp(body.country.toUpperCase(), body.transferCode)
  if (!result.success) {
    throw createError({ statusCode: result.status === 'disabled' ? 409 : 400, statusMessage: 'Could not resend', message: result.error || 'Could not resend the OTP' })
  }
  return { transferCode: body.transferCode, status: 'otp' }
})
