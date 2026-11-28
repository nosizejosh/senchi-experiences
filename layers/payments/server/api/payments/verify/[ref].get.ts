import { verifyTransaction } from '../../../utils/paystack'

export default defineEventHandler(async (event) => {
  const ref = getRouterParam(event, 'ref')
  if (!ref) {
    throw createError({ statusCode: 400, statusMessage: 'Payment reference is required' })
  }

  const config = useRuntimeConfig()
  const secretKey = (config as any).paystackSecretKey as string | undefined
  if (!secretKey) {
    throw createError({ statusCode: 500, statusMessage: 'Paystack is not configured' })
  }

  const result = await verifyTransaction(ref, secretKey)

  return result
})
