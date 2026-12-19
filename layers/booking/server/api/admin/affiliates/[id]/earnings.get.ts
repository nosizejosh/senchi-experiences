import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { affiliateEarnings } from '../../../../utils/referrals'

/** GET /api/admin/affiliates/:id/earnings — each completed booking's margin and the affiliate's share, owed or paid (D171) */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Affiliate not found' })
  setHeader(event, 'cache-control', 'private, no-store')
  return (await affiliateEarnings(id)).map(e => ({ bookingCode: e.bookingCode, onDate: e.onDate, marginPesewas: e.marginPesewas, marginParts: e.marginParts, amountPesewas: e.amountPesewas, whtRateBp: e.whtRateBp, withheldPesewas: e.withheldPesewas, status: e.status, paidAt: e.paidAt?.toISOString() ?? null, reference: e.reference }))
})
