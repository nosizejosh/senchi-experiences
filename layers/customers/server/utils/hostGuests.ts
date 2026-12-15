import { getAdminDB } from '~~/server/utils/db-admin'
import { guestFromRow, guestsQuery, PAGE } from './guestsQuery'

/**
 * The host's guests from its bookings (#383, D128), searched and paged. The
 * route checks the caller's access to this host first. Staff read the
 * contact here (the host's own guests, D24); it is never logged.
 */
export async function listGuests(organizationId: string, opts: { q?: string, page?: number }, now = new Date()) {
  const today = now.toISOString().slice(0, 10)
  const rows = (await getAdminDB().execute(guestsQuery(organizationId, opts, today))).rows as Record<string, unknown>[]
  const page = Math.max(1, Math.min(400, opts.page ?? 1))
  // A page past the end has no row to count from: the first page has the total
  const total = rows.length || page === 1
    ? Number(rows[0]?.total ?? 0)
    : Number(((await getAdminDB().execute(guestsQuery(organizationId, { ...opts, page: 1 }, today))).rows[0] as Record<string, unknown> | undefined)?.total ?? 0)
  return { guests: rows.map(guestFromRow), total, page, pageSize: PAGE }
}
