import { z } from 'zod'
import { requireHostAccess, UUID } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { PayoutError, registerRecipient } from '../../../../utils/payoutList'

const body = z.object({
  partnerId: z.string().regex(UUID),
  /** The name on the mobile-money account */
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(9).max(16),
  network: z.enum(['MTN', 'Telecel', 'AT'])
})

/**
 * POST /api/host/:slug/payouts/recipients — registers a partner's mobile
 * money with Paystack so pay now can reach them (#46). A sys-admin with
 * two-step sign-in, payouts switched on. The number goes to Paystack only:
 * we keep Paystack's recipient code, never the number (D12).
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const access = await requireHostAccess(event, { write: true })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the partner, the account name, its mobile-money number and network (MTN, Telecel or AT)' })
  try {
    return await registerRecipient({ hostId: access.org.id, ...b.data, by: user.id })
  }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
