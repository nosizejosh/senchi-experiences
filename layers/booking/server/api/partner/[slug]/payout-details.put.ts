import { z } from '../../../../../shared/app/utils/zod'
import { allowRequest } from '~~/server/utils/rateLimit'
import { requirePartnerAccess } from '../../../utils/partnerPortal'
import { savePayoutAccount } from '../../../utils/payoutDetails'
import { PayoutError } from '../../../utils/payoutList'
import { requireTwoStep } from '../../../utils/twoStep'

const body = z.object({
  /** The name on the mobile-money account */
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(9).max(20),
  network: z.enum(['MTN', 'Telecel', 'AT'])
})

/**
 * PUT /api/partner/:slug/payout-details — the partner sets or changes the
 * mobile money it is paid to (#67, D290). The partner's own owners and admins
 * with two-step sign-in (a sys-admin sets it on the host's Payouts page, never
 * here as the partner); only while payouts are on. A change of an account
 * already set waits before it is paid, and every owner and admin is emailed.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event, { answer: true })
  await requireTwoStep(access.user.id, 'change where you are paid')
  // Each try is an account made at Paystack
  if (!allowRequest(`payout-details:${access.org.id}`, 5, 3_600_000)) throw createError({ statusCode: 429, statusMessage: 'Changed too many times. Try again in an hour.' })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the name on the account, its mobile-money number and its network (MTN, Telecel or AT)' })
  try {
    return await savePayoutAccount({ partnerId: access.org.id, account: b.data, by: access.user.id, self: true })
  }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
