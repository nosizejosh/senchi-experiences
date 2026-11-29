import { verifyTransaction } from '../../../utils/paystack'
import { requireSysAdmin } from '../../../utils/requireSysAdmin'
import { paystackError } from '../../../utils/paystackError'

/** GET /api/payments/verify/:ref — admin only for now (D23). */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const ref = getRouterParam(event, 'ref')
  if (!ref) {
    throw createError({ statusCode: 400, statusMessage: 'Payment reference is required' })
  }

  const config = useRuntimeConfig()
  const secretKey = (config as any).paystackSecretKey as string | undefined
  if (!secretKey) {
    throw createError({ statusCode: 500, statusMessage: 'Paystack is not configured' })
  }

  const result = await verifyTransaction(ref, secretKey).catch(paystackError)

  return result
})
