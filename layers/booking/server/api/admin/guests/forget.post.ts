import { z } from 'zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { forgetGuest, GuestDataError } from '../../../utils/guestData'

const body = z.object({
  q: z.string().trim().min(5).max(254),
  /** What the search showed; 409 if it changed */
  expect: z.object({ bookings: z.number().int().min(0), signups: z.number().int().min(0), plans: z.number().int().min(0).optional(), surprises: z.number().int().min(0).optional(), asks: z.number().int().min(0).optional(), albumItems: z.number().int().min(0).optional() })
})

/**
 * POST /api/admin/guests/forget — forgets a guest at their request (#47,
 * #348, D125): anonymises their bookings and sign-ups, never deletes them.
 * And their part of shared trip plans (#515, D231). A sys-admin with
 * two-step sign-in. Refused while a booking or a plan is still to come. Can't be undone; audited with the codes and the fields cleared.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the phone number or email and what the search showed' })
  setHeader(event, 'cache-control', 'private, no-store')
  try {
    return await forgetGuest(b.data.q, b.data.expect, user.id)
  }
  catch (err) {
    if (err instanceof GuestDataError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
