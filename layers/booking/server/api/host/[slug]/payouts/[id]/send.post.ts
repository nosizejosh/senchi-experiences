import { z } from 'zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requirePayoutAccess } from '../../../../../utils/payoutAccess'
import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { PayoutError, sendPayout } from '../../../../../utils/payoutList'

const body = z.object({ expectPesewas: z.number().int().positive() })

/**
 * POST /api/host/:slug/payouts/:id/send — pay now (#46): sends the payout by
 * Paystack transfer. A sys-admin with two-step sign-in (D12, D61), payouts
 * switched on, the partner's mobile money registered. The amount is the
 * payout's, never the request's; the request only confirms the one shown.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const access = await requirePayoutAccess(event, { write: true })
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the amount you were shown' })
  try {
    return await sendPayout(access.org.id, id, { expectPesewas: b.data.expectPesewas, by: user.id })
  }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
