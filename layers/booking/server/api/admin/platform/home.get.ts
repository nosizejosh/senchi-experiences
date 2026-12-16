import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { homeForPlatform } from '../../../utils/platformHome'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const query = z.object({ from: day, to: day, period: z.enum(['daily', 'weekly', 'monthly']).default('daily') })
  .refine(q => q.from <= q.to && Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`) <= 400 * 86_400_000)

/**
 * GET /api/admin/platform/home?from=&to=&period= — the 82Brands Home's cards,
 * chart and latest bookings across every host (#524, D188), in pesewas,
 * worked out here. Sys-admins only: the server refuses everyone else (D27),
 * hosts included, because the margin is never shown to them (D35). No guest
 * contact details.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give from and to as YYYY-MM-DD, at most 400 days apart, and period daily, weekly or monthly' })
  setHeader(event, 'cache-control', 'private, no-store')
  return await homeForPlatform(parsed.data)
})
