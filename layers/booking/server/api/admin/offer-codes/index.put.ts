import { z } from 'zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { saveOfferCode } from '../../../utils/referrals'
import { BookingError } from '../../../utils/submitBooking'
import { normaliseCode } from '../../../../../catalogue/shared/utils/promo'

const pesewas = z.record(z.string().regex(/^[a-z0-9-]{2,60}$/), z.number().int())
const body = z.object({
  code: z.string().max(30),
  create: z.boolean().default(false),
  label: z.string().max(80),
  amounts: pesewas,
  minSpend: pesewas.default({}),
  maxUses: z.number().int(),
  startsOn: z.string().max(10).nullable().default(null),
  endsOn: z.string().max(10).nullable().default(null),
  active: z.boolean(),
  reason: z.string().trim().min(3).max(300)
})

/**
 * PUT /api/admin/offer-codes — adds (`create: true`) or changes an offer
 * code (D100, D171): amounts and minimums by occasion, uses, dates, on or
 * off. A sys-admin with two-step sign-in and a reason. The seed file no
 * longer changes a code saved here.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the code, its amounts, uses, dates and a reason' })
  const { code, create, reason, ...input } = b.data
  try {
    return await saveOfferCode(normaliseCode(code), input, { userId: user.id, reason, create })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
