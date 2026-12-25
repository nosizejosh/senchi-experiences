import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isBookingCode } from '../../shared/utils/holds'
import { checkBookingToken } from './bookingLink'
import type { ratingsOf } from './ratings'

/** The booking a guest's signed link names, or 404 for a wrong code and a wrong token alike (D69) */
export async function bookingByLink(event: H3Event, token: unknown): Promise<string> {
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code)) throw notFound()
  const [row] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!row || typeof token !== 'string' || !checkBookingToken(row.id, token)) throw notFound()
  return row.id
}

/** What the guest's page gets: no ids of ours */
export const guestRatings = (r: Awaited<ReturnType<typeof ratingsOf>>) => r && { ...r, stops: r.stops.map(({ productId: _p, ...s }) => s) }
