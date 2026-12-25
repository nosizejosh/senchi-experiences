import { z } from '../../../../../../shared/app/utils/zod'
import { allowRequest } from '~~/server/utils/rateLimit'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { saveHostPayoutAccount } from '../../../../utils/payoutDetails'
import { PayoutError } from '../../../../utils/payoutList'
import { requireTwoStep } from '../../../../utils/twoStep'

const body = z.object({
  /** The name on the mobile-money account */
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(9).max(20),
  network: z.enum(['MTN', 'Telecel', 'AT'])
})

/**
 * PUT /api/host/:slug/payouts/account — the host sets or changes the mobile
 * money it is paid to for its own stays and experiences (#730, D328). Its own
 * owners and admins with two-step sign-in (a sys-admin registers it on
 * `recipients`, never here as the host); only while payouts are on. A change
 * waits before it is paid, and every owner and admin is emailed.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  if (access.role !== 'owner' && access.role !== 'admin') throw createError({ statusCode: 403, statusMessage: 'Only the host\'s own owners and admins set this here' })
  await requireTwoStep(access.user.id, 'change where you are paid')
  // Each try is an account made at Paystack
  if (!allowRequest(`payout-details:${access.org.id}`, 5, 3_600_000)) throw createError({ statusCode: 429, statusMessage: 'Changed too many times. Try again in an hour.' })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the name on the account, its mobile-money number and its network (MTN, Telecel or AT)' })
  try {
    return await saveHostPayoutAccount({ hostId: access.org.id, account: b.data, by: access.user.id, self: true })
  }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
