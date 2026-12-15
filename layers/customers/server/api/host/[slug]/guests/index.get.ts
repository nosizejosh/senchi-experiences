import { z } from 'zod'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { listGuests } from '../../../../utils/hostGuests'

const query = z.object({
  q: z.string().max(80).optional(),
  page: z.coerce.number().int().min(1).max(400).optional()
})

/**
 * GET /api/host/:slug/guests?q=&page= — the host's guests from its bookings
 * (#383, D128): name, phone, email, bookings and totals. The host's members,
 * or a sys-admin. The search words are never logged.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Search with q (at most 80 letters) and page' })
  setHeader(event, 'cache-control', 'private, no-store')
  return await listGuests(access.org.id, parsed.data)
})
