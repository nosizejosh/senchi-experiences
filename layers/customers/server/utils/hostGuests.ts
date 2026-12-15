import { and, eq, ne, sql } from 'drizzle-orm'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { guestMatches, guestsFrom, type GuestBookingRow } from '../../shared/utils/guests'

const PAGE = 25

/**
 * The host's guests from its bookings (#383, D128), searched and paged. The
 * route checks the caller's access to this host first. Staff read the
 * contact here (the host's own guests, D24); it is never logged.
 */
export async function listGuests(organizationId: string, opts: { q?: string, page?: number }, now = new Date()) {
  const rows = await getAdminDB().select({
    code: booking.code,
    status: booking.status,
    onDate: booking.onDate,
    createdAt: sql<string>`to_char(${booking.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`,
    contactName: booking.contactName,
    contactPhone: booking.contactPhone,
    contactEmail: booking.contactEmail,
    totalPesewas: booking.totalPesewas,
    // Paid in, less refunds out (as the bookings list works it out)
    netPesewas: sql<number>`(coalesce((select sum(p.amount_pesewas) from payment p where p.booking_id = "booking"."id" and p.status = 'success'), 0)
      - coalesce((select sum(r.amount_pesewas) from payment_refund r where r.booking_id = "booking"."id" and r.status = 'processed'), 0))::int`
  }).from(booking).where(and(eq(booking.organizationId, organizationId), ne(booking.status, 'expired')))
  const all = guestsFrom(rows.map(r => ({ ...r, netPesewas: Number(r.netPesewas) })) as GuestBookingRow[], now.toISOString().slice(0, 10))
  const found = opts.q ? all.filter(g => guestMatches(g, opts.q!.slice(0, 80))) : all
  const page = Math.max(1, Math.min(400, opts.page ?? 1))
  // The names and emails seen are for the search here, not for the page
  return { guests: found.slice((page - 1) * PAGE, page * PAGE).map(({ seen: _seen, ...g }) => g), total: found.length, page, pageSize: PAGE }
}
