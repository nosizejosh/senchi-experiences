import { z } from 'zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { saveCodeSettings } from '../../../utils/codeSettings'
import { BookingError } from '../../../utils/submitBooking'
import { withDefaults } from '../../../../shared/utils/codes'

const body = z.object({
  settings: z.record(z.string(), z.unknown()),
  reason: z.string().max(300),
  /** The version the page read (`updatedAt` from GET; null before the first save) */
  basedOn: z.string().max(40).nullable()
})

/**
 * PUT /api/admin/codes/settings — saves the settings (D170, D171). Money
 * rules, so a sys-admin with two-step sign-in, a reason, and every value
 * inside its bounds (422 lists each problem). 409 when someone saved since
 * the page read them. Applies forward only.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the settings, a reason and the version you read' })
  try {
    return await saveCodeSettings(withDefaults(b.data.settings), { userId: user.id, reason: b.data.reason, basedOn: b.data.basedOn })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
