import { z } from 'zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { findGuest, GuestDataError, sayOnBookings } from '../../../utils/guestData'

const body = z.object({ q: z.string().trim().min(5).max(254) })

/**
 * POST /api/admin/guests/find — what we hold for one phone number or email
 * (#47, D125): bookings as organiser or payer, interest sign-ups with
 * their consent, and shared trip plans joined with a phone (#515, D231). Sys-admins only. A POST, so the phone or email never sits
 * in an address, a browser history or an access log; never logged here.
 */
export default defineEventHandler(async (event) => {
  const admin = await requireSysAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give a phone number or an email address' })
  setHeader(event, 'cache-control', 'private, no-store')
  try {
    const found = await findGuest(b.data.q)
    // Each booking's host reads that its guest was looked up (#1035)
    await sayOnBookings('guest.looked_up', found.bookings, { userId: admin.id })
    return found
  }
  catch (err) {
    if (err instanceof GuestDataError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
