import { z } from 'zod'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { BOOKING_STATUSES } from '~~/server/database/schema'
import { listBookings } from '../../../../utils/staffBookings'

const query = z.object({
  q: z.string().max(80).optional(),
  status: z.enum(['active', ...BOOKING_STATUSES]).optional(),
  when: z.enum(['upcoming', 'past', 'all']).optional(),
  page: z.coerce.number().int().min(1).max(400).optional(),
  came: z.enum(['made', 'sent', 'ai']).optional(),
  assistant: z.string().regex(/^[a-z0-9._-]{1,80}$/).optional(),
  madeFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  madeTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
})

/**
 * GET /api/host/:slug/bookings?q=&status=&when=&page=&came=&assistant=&madeFrom=&madeTo=
 * — the host's bookings (#45, D104): search by code, the guest's name, phone
 * or email; filter by status (or `active`) and upcoming, past or all; by
 * where it came from through AI assistants (made, sent or either, and which
 * one, #431) and the days it was made, as Home's card counts them. Each row
 * says how an assistant brought it, if one did; never the agent's own words. The host's members, or a
 * sys-admin. The search words are never logged.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Search with q, status, when (upcoming, past or all), page, came (made, sent or ai), assistant, madeFrom and madeTo (YYYY-MM-DD)' })
  setHeader(event, 'cache-control', 'private, no-store')
  return await listBookings(access.org.id, parsed.data)
})
