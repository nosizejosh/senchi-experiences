import { z } from 'zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { exportGuest, GuestDataError } from '../../../utils/guestData'

const body = z.object({ q: z.string().trim().min(5).max(254) })

/**
 * POST /api/admin/guests/export — a copy of everything we hold for one phone
 * number or email, as JSON for the guest (#47, D125). A sys-admin with
 * two-step sign-in: it carries the person's details. Audited with the
 * booking codes only.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give a phone number or an email address' })
  setHeader(event, 'cache-control', 'private, no-store')
  try {
    return await exportGuest(b.data.q, user.id)
  }
  catch (err) {
    if (err instanceof GuestDataError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
