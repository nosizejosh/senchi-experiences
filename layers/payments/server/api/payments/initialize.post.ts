import { z } from 'zod'
import { initializeCheckout } from '../../utils/paystack'

const bodySchema = z.object({
  /** Amount in pesewas (Ghana cedis × 100). Must be a positive integer. */
  amountPesewas: z.number().int().positive(),
  email: z.email(),
  /** Booking code that seeds the payment reference. */
  bookingCode: z.string().min(1),
  /**
   * Attempt counter. Combined with bookingCode to form the payment reference:
   * "<bookingCode>-<attemptNumber>". Defaults to 1.
   */
  attemptNumber: z.number().int().positive().default(1),
  name: z.string().optional(),
  callbackUrl: z.string().url().optional()
})

export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, bodySchema.parse)

  const config = useRuntimeConfig()
  const secretKey = (config as any).paystackSecretKey as string | undefined
  if (!secretKey) {
    throw createError({ statusCode: 500, statusMessage: 'Paystack is not configured' })
  }

  const reference = `${body.bookingCode}-${body.attemptNumber}`

  const result = await initializeCheckout(
    {
      amountPesewas: body.amountPesewas,
      email: body.email,
      reference,
      bookingCode: body.bookingCode,
      name: body.name,
      callbackUrl: body.callbackUrl
    },
    secretKey
  )

  return result
})
