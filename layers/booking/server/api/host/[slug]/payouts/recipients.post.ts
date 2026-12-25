import { z } from 'zod'
import { requireHostAccess, UUID } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { saveHostPayoutAccount, savePayoutAccount } from '../../../../utils/payoutDetails'
import { PayoutError } from '../../../../utils/payoutList'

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
 * we keep Paystack's codes and the last three digits, never the number (D12,
 * D290). A partner sets its own at PUT /api/partner/:slug/payout-details.
 * The host's own id registers where the host is paid for its own stops (#730).
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const access = await requireHostAccess(event, { write: true })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the partner, the account name, its mobile-money number and network (MTN, Telecel or AT)' })
  try {
    const { partnerId, ...account } = b.data
    if (partnerId === access.org.id) return await saveHostPayoutAccount({ hostId: partnerId, account, by: user.id, self: false })
    const link = await getAdminDB().execute(sql`select 1 from partnership where host_organization_id = ${access.org.id}::uuid and partner_organization_id = ${partnerId}::uuid`)
    if (!link.rows.length) throw new PayoutError(404, 'Not one of this host\'s partners')
    return await savePayoutAccount({ partnerId, account, by: user.id, self: false })
  }
  catch (err) {
    if (err instanceof PayoutError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
