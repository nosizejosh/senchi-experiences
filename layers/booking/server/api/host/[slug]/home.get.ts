import { z } from 'zod'
import { requireHostAccess } from '../../../../../catalogue/server/utils/hostCatalogue'
import { homeForHost } from '../../../utils/staffBookings'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const query = z.object({ from: day, to: day, period: z.enum(['daily', 'weekly', 'monthly']).default('daily') })
  .refine(q => q.from <= q.to && Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`) <= 400 * 86_400_000)

/**
 * GET /api/host/:slug/home?from=&to=&period= — Home's cards, chart and latest
 * bookings for a host (#45, D104), in pesewas, worked out here. The host's
 * members, or a sys-admin. Guest names only, never contact details.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give from and to as YYYY-MM-DD, at most 400 days apart, and period daily, weekly or monthly' })
  setHeader(event, 'cache-control', 'private, no-store')
  return await homeForHost(access.org.id, parsed.data)
})
