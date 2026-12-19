import { and, eq, sql } from 'drizzle-orm'
import { z } from '../../../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { NOTE_MAX, noteProblem } from '../../../../../../shared/utils/notes'
import { booking, bookingNote } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'

const body = z.object({ body: z.string().max(NOTE_MAX * 2) })

/**
 * POST /api/host/:slug/bookings/:code/notes — a staff note on a booking
 * (#379, D147). Every member of the host, or a sys-admin. Body: { body }, 1
 * to 1000 characters, never a card or ID number (400). Kept with who wrote
 * it; shown in the booking's history to staff, never to the guest. The note
 * is never logged or copied into the audit log.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: `Write a note of up to ${NOTE_MAX} characters.` })
  const problem = noteProblem(parsed.data.body)
  if (problem) throw createError({ statusCode: 400, statusMessage: problem })
  // Under a lock on the booking, so forgetting the guest and a new note can't cross
  const row = await getAdminDB().transaction(async (tx) => {
    const [found] = await tx.select({ id: booking.id }).from(booking).where(and(eq(booking.code, code), eq(booking.organizationId, access.org.id))).limit(1)
    if (!found) throw createError({ statusCode: 404, statusMessage: 'Booking not found' })
    await tx.execute(sql`select id from booking where id = ${found.id}::uuid for update`)
    const [b] = await tx.select({ forgottenAt: booking.forgottenAt }).from(booking).where(eq(booking.id, found.id)).limit(1)
    if (b!.forgottenAt) throw createError({ statusCode: 409, statusMessage: 'This guest asked to be forgotten, so no notes are kept about them.' })
    return (await tx.insert(bookingNote).values({ organizationId: access.org.id, bookingId: found.id, authorId: access.user.id, body: parsed.data.body.trim() }).returning({ id: bookingNote.id, createdAt: bookingNote.createdAt }))[0]
  })
  setHeader(event, 'cache-control', 'private, no-store')
  return { id: row!.id, at: row!.createdAt }
})
