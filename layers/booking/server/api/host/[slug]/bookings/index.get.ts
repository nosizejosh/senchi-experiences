import { z } from 'zod'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { BOOKING_STATUSES } from '~~/server/database/schema'
import { listBookings } from '../../../../utils/staffBookings'

const query = z.object({
  q: z.string().max(80).optional(),
  status: z.enum(['active', ...BOOKING_STATUSES]).optional(),
  when: z.enum(['upcoming', 'past', 'all']).optional(),
  page: z.coerce.number().int().min(1).max(400).optional()
})

/**
 * GET /api/host/:slug/bookings?q=&status=&when=&page= — the host's bookings
 * (#45, D104): search by code, the guest's name, phone or email; filter by
 * status (or `active`) and upcoming, past or all. The host's members, or a
 * sys-admin. The search words are never logged.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Search with q, status, when (upcoming, past or all) and page' })
  setHeader(event, 'cache-control', 'private, no-store')
  return await listBookings(access.org.id, parsed.data)
})
