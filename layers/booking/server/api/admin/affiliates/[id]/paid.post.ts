import { z } from '../../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { markAffiliatePaid } from '../../../../utils/referrals'
import { BookingError } from '../../../../utils/submitBooking'

const body = z.object({ reference: z.string().trim().min(3).max(80), confirm: z.literal(true), expectPesewas: z.number().int().min(0) })

/**
 * POST /api/admin/affiliates/:id/paid — marks what's owed paid, with the
 * transfer's reference (D171). Only from the smallest payout up; a sys-admin
 * with two-step sign-in who ticked that it can't be undone.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!/^[0-9a-f-]{36}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Affiliate not found' })
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the payment\'s reference, what was sent and confirm' })
  try {
    return await markAffiliatePaid(id, { userId: user.id, reference: b.data.reference, expectPesewas: b.data.expectPesewas })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
