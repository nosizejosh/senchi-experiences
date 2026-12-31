import { z } from '../../../../../../../shared/app/utils/zod'
import { markPaid, PayoutError } from '../../../../../../../booking/server/utils/payoutList'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { tipPayoutToPay } from '../../../../../utils/tipPayouts'

/** POST /api/admin/tips/payouts/:id/paid — a spotter's cash, sent by hand and marked paid with its mobile-money reference, by the payout list's own `markPaid()`: the amount shown, once. Sys-admins with two-step sign-in, while Rewards in cash is on (D508) */
const body = z.object({ reference: z.string().trim().regex(/^[A-Za-z0-9._-]{4,40}$/), expectPesewas: z.number().int().positive() }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Give the mobile-money reference (4 to 40 letters, digits, dots, dashes) and the amount you were shown' })
  const id = routeId(event)
  const org = await tipPayoutToPay(id)
  try { return await markPaid(org, id, { ...input.data, by: me.id }) }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
